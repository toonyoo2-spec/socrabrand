import assert from 'node:assert/strict';
import {deckId,pageNumbers,planConcept,requestsFor,conceptOnly,beamPages,beamRequests} from '../concept-layout.mjs';
import {applyConcept} from '../concept-google.mjs';
assert.deepEqual(pageNumbers('1,2, 2-5, 8~9',12),[1,2,3,4,5,8,9]);
for(const bad of ['0','1,','3-2','13','x'])assert.throws(()=>pageNumbers(bad,12));
assert.throws(()=>deckId('https://example.com/presentation/d/socra/edit'));
assert.equal(deckId('https://docs.google.com/presentation/d/abc/edit?slide=id.p'),'abc');
const r={x:12,y:18,w:650,h:350};
const blocks=planConcept('소수와 합성수\n소수의 약수는 두 개이다.\n예 2, 3, 5, 7',r,{w:720,h:405},(s,f)=>s.length*f*.7);
assert.ok(blocks.every(b=>b.font>=18&&b.x+b.w<=720*.765&&b.y+b.h<=405*.91));
assert.throws(()=>planConcept('좁은 영역',{...r,h:12},{w:720,h:405},()=>40));
const requests=requestsFor('page_a','image_a',r,blocks);
assert.deepEqual(requests.filter(q=>q.deleteObject),[{deleteObject:{objectId:'image_a'}}]);
const deck={presentationId:'qa',revisionId:'r1',title:'검수'};
const calls=[];
const run=async (revision,copyStatus=200)=>{
  calls.length=0;
  globalThis.fetch=async(url,init)=>{
    calls.push({url,body:init.body&&JSON.parse(init.body)});
    if(url.includes('?fields=revisionId'))return Response.json({revisionId:revision});
    if(url.includes('/copy?'))return Response.json({id:'backup'},{status:copyStatus});
    return Response.json({});
  };
  return applyConcept({headers:{}},deck,requests,()=>{});
};
await assert.rejects(run('changed'));assert.equal(calls.length,1);
await assert.rejects(run('r1',403));assert.equal(calls.length,2);
await run('r1');assert.equal(calls.length,3);
assert.equal(calls[2].body.writeControl.requiredRevisionId,'r1');
console.log('Passed page ranges, layout, selected image, backup and concurrent edits.');

const conceptPage={objectId:'lesson_8',pageElements:[
  {objectId:'template',shape:{text:{textElements:[{textRun:{content:'개념 부분\n'}}]}}},
  {objectId:'first',image:{}},{objectId:'second',image:{}}
]};
assert.equal(conceptOnly(conceptPage),true);
assert.equal(conceptOnly({...conceptPage,pageElements:[...conceptPage.pageElements,{objectId:'manual',shape:{text:{textElements:[{textRun:{content:'수업 메모'}}]}}}]}),false);
const content=Array.from({length:20},(_,i)=>'개념 '+i);
const output=beamPages(content.join('\n'),{w:720,h:405},s=>s.length*15);
assert.ok(output.length>1);
assert.deepEqual(output.flat().map(i=>i.text),content);
const batch=beamRequests(conceptPage,8,{w:720,h:405},output);
assert.deepEqual(batch.filter(r=>r.deleteObject).map(r=>r.deleteObject.objectId),['template','first','second']);
assert.equal(batch.find(r=>r.createSlide).createSlide.insertionIndex,8);
const {readDeck}=await import('../concept-google.mjs');
for(const [stored,current,expected] of [['51','51',true],['50','51',false],['51','52',false]]){
  globalThis.fetch=async url=>{
    if(url.includes('capabilities'))return Response.json({version:'51',parents:['folder'],mimeType:'application/vnd.google-apps.presentation',capabilities:{canEdit:true,canCopy:true}});
    if(url.includes('slides.googleapis.com'))return Response.json({revisionId:'snapshot'});
    if(url.includes('alt=media'))return Response.json({presentationId:'qa',version:stored,pages:{p8:'검수 문구'}});
    if(url.includes('fields=version'))return Response.json({version:current});
    return Response.json({files:[{id:'review'}]});
  };
  assert.equal(Boolean((await readDeck({headers:{}},'qa')).reviewedPages),expected);
}
