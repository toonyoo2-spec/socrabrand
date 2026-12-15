// Run the listener in a fixture with no keychain, external network or live data.
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const home=await mkdtemp(path.join(tmpdir(),'review-test-'));
const original=globalThis.fetch;
try {
  const id='11111111-1111-1111-1111-111111111111';
  const source=await readFile(new URL('../worker/listener.mjs',import.meta.url),'utf8');
  const code=source.replace(/const python=.*?;/,"const python='python3';")
    .replace('void getSessionKey();',"sessionKey=Promise.resolve('fixture');")
    .replace(/\nconnect\(\);\s*$/,'\nexport {drain}; export function stop(){clearTimeout(retryTimer);}');
  assert.ok(code.includes('export {drain}')&&code.includes("Promise.resolve('fixture')"));
  await writeFile(path.join(home,'listener.mjs'),code);
  await writeFile(path.join(home,'connection.json'),JSON.stringify({key:'fixture',url:'https://test.invalid',anon:'demo',evidence:home}));
  await mkdir(path.join(home,id,'result.json'),{recursive:true});
  await writeFile(path.join(home,'homework.py'),`
import sys,json
if '--lesson' in sys.argv:
    assert json.load(open('submission.json'))['snapshot']=='new'
    json.dump(dict(status='passed',summary='ok'),open('result.json','w'))
else:
    print(json.dumps(dict(content='ok')))
`);
  let lesson=true,offline=false,work=1;
  const log=[];
  globalThis.fetch=async(url,{body})=>{
    const args=JSON.parse(body);
    if(url.endsWith('/math_review_worker')){
      if(offline) throw new TypeError('review endpoint offline');
      if(!lesson)return Response.json(null);
      lesson=false;return Response.json({id,snapshot:'new'});
    }
    if(url.endsWith('/math_finish_output_review'))log.push(args.p_status);
    if(url.endsWith('/math_homework_text_worker')){
      if(args.p_action==='next')return Response.json(work ? {question:{question_id:work},claim:'fixture'}:{});
      log.push(args.p_action);work=0;
    }
    return Response.json(true);
  };
  const listener=await import(pathToFileURL(path.join(home,'listener.mjs')));
  try {
    await listener.drain();
    assert.deepEqual(log,['passed','save']);
    assert.equal((await readdir(path.join(home,id))).filter(f=>f.endsWith('.tmp')).length,0);
    offline=true;work=2;await listener.drain();
    assert.deepEqual(log,['passed','save','save']);
  }finally{listener.stop();}
  console.log('Passed offline review evidence and independent homework recovery.');
}finally{globalThis.fetch=original;await rm(home,{recursive:true,force:true});}
