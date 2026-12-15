import assert from 'node:assert/strict';
import {requestWithTimeout} from '../network.mjs';
import {buildSheetWrites,sheetDestination} from '../sheet-sync.mjs';
import {saveSlidesToStaffDrive,openDestinationFolder,highestDriveVersion} from '../google-drive.mjs';

const original=globalThis.fetch;
try {
  let calls=0;
  globalThis.fetch=async()=> (++calls===1 ? new Response(null,{status:503}) : Response.json({ok:true}));
  assert.equal((await requestWithTimeout('https://test.invalid')).status,200);
  assert.equal(calls,2);
  calls=0;
  globalThis.fetch=async()=>{calls++;throw new TypeError('offline');};
  await assert.rejects(requestWithTimeout('https://test.invalid',{method:'POST'}),/offline/);
  assert.equal(calls,1);
  calls=0;
  globalThis.fetch=async()=>{calls++;return new Response(null,{status:403});};
  await assert.rejects(openDestinationFolder({headers:{}},{id:'folder'}),/열 수 없습니다/);
  assert.equal(calls,1);

  let pending, saved, uploads=0, starts=0;
  globalThis.fetch=async(url,{method='GET',body})=>{
    const u=new URL(url);
    if(method==='GET'){
      const q=u.searchParams.get('q');
      if(q.includes('name contains')) return Response.json({files:[
        {name:'실력탄탄',mimeType:'application/vnd.google-apps.presentation'},
        {name:'실력탄탄2_v9',mimeType:'application/vnd.google-apps.presentation'}
      ]});
      if(saved) assert.ok(q.includes(saved.appProperties.socraMathGeneration));
      return Response.json({files:saved?[saved]:[]});
    }
    if(method==='POST'){
      starts++;pending=JSON.parse(body);
      return new Response(null,{headers:{location:'https://www.googleapis.com/upload/drive/test'}});
    }
    assert.equal(method,'PUT');
    uploads++;saved={...pending,id:'saved'};
    throw new TypeError('lost response after commit');
  };
  const folder={id:'folder',canAddChildren:true};
  assert.equal(await highestDriveVersion({headers:{}},folder,'실력탄탄'),1);
  const send=()=>saveSlidesToStaffDrive({headers:{}},new Blob(['ppt']),'실력탄탄','s',folder,async()=>{},'rpm',2);
  assert.equal(await send(),'https://docs.google.com/presentation/d/saved/edit');
  assert.equal(await send(),'https://docs.google.com/presentation/d/saved/edit');
  assert.equal(saved.name,'실력탄탄_v2');
  assert.equal(uploads,1);assert.equal(starts,1);
} finally { globalThis.fetch=original; }

const target=sheetDestination({id:'oh-pending'},'https://docs.google.com/spreadsheets/d/test/edit');
const writes=buildSheetWrites(target,{quiz_mode:'practice'},{selections:[],stage_questions:[
  {slot:1,question_id:null,quiz_override:{kind:'choice',source:'교사 자료',prompt:'합은?',choices:'2\n4\n6\n8\n10',answer:'3'}},
  {slot:2,question_id:null,quiz_override:{kind:'short',prompt:'합은?',answer:'3',choices:''}}
]});
assert.deepEqual(writes,[['T','직접 출제 · 교사 자료\n합은?\n1. 2\n2. 4\n3. 6\n4. 8\n5. 10\n정답 3번'],['U','직접 출제\n합은?\n정답 3']]);
console.log('Passed read retry, 403, single write after lost acknowledgement, legacy version and practice sheet cases.');
