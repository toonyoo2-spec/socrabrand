import assert from 'node:assert/strict';
import {waitForLessonText,bookQuestions} from '../lesson-text.mjs';
const pick={question_id:1}, direct={quiz_override:{prompt:'직접 출제'}};
const edited={...direct,question_id:2},book={question_id:3,quiz_override:{book_quiz:{retained:[1,2,3,5]}}};
assert.deepEqual(bookQuestions([pick],[direct,edited,book]),[pick,book]);
assert.deepEqual(bookQuestions([],[edited],true),[edited]);
let requests=0, ticks=0;
const opts={questions:[pick], readQuestions:async()=>[{...pick,book:'개념원리',label:'80p 9번',gothic_content:{stem:ticks>=3?'문제':'  '}}],
  readReview:async()=>({status:ticks?'running':'attention'}),requestReview:async()=>requests++,
  sleep:async()=>ticks++, now:()=>ticks*1000};
await waitForLessonText(opts);
assert.equal(requests,1);
await waitForLessonText(opts);
assert.equal(requests,1);
ticks=0;
await assert.rejects(waitForLessonText({...opts,readReview:async()=>({status:'attention'})}),/80p 9번/);
assert.equal(requests,2);
ticks=0;
await assert.rejects(waitForLessonText({...opts,readQuestions:async()=>[]}),/찾지 못했습니다/);
await assert.rejects(waitForLessonText({...opts,readReview:async()=>({status:'queued'}),now:()=>ticks*240000}),/잠시 후/);
assert.equal(requests,2);
console.log('Lesson text queue, auto retry, timeout and custom quiz checks passed');
