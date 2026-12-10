import assert from 'node:assert/strict';
import {waitForHomeworkText} from '../homework-text.mjs';
const pick={slot:1,question_id:17};
const q={question_id:17,book:'개념원리',label:'16p 5번'};
const ready={...q,gothic_content:{stem:'본문'}};
function setup(overrides={}) {
  let elapsed=0;
  return {readPicks:async()=>[pick],readQuestions:async()=>[q],readJobs:async()=>[],
    sleep:async ms=>{elapsed+=ms;},now:()=>elapsed,...overrides};
}
assert.deepEqual(await waitForHomeworkText(setup({readPicks:async()=>[],readQuestions:assert.fail})),[]);
assert.deepEqual(await waitForHomeworkText(setup({readQuestions:async()=>[ready],readJobs:assert.fail})),[pick]);
let reads=0;let message='';
assert.deepEqual(await waitForHomeworkText(setup({readQuestions:async()=>[++reads>1?ready:q],progress:s=>{message=s;}})),[pick]);
assert.match(message,/16p 5번/);
let changed=false;
assert.deepEqual(await waitForHomeworkText(setup({readPicks:async()=>changed?[]:[pick],sleep:async()=>{changed=true;}})),[]);
await assert.rejects(waitForHomeworkText(setup({readQuestions:async()=>[]})),/변경/);
await assert.rejects(waitForHomeworkText(setup()),/선택은 저장/);
await assert.rejects(waitForHomeworkText(setup({readJobs:async()=>[{question_id:17,state:'attention',detail:'판독 불가'}]})),/16p 5번.*판독 불가/);
console.log('Verified empty, cached, pending, removed, missing, delayed and attention cases.');
