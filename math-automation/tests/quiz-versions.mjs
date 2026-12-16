import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {quizChanges} from '../quiz-versions.mjs';

const quizzes=Array.from({length:5},(_,i)=>({slot:i+1,kind:'short',prompt:'문제 '+(i+1),answer:'1',choices:''}));
quizzes[4].prompt='수'.repeat(141);
const draft=structuredClone(quizzes);
draft[2].prompt='새 문제';draft[2].answer='-1';
assert.deepEqual(quizChanges(quizzes,[...quizzes].reverse()),[]);
assert.deepEqual(quizChanges(quizzes,draft).map(c=>c.slot),[3]);
for(const field of ['kind','prompt','choices','answer']){
  const copy=structuredClone(quizzes);copy[0][field]='다름';
  assert.equal(quizChanges(quizzes,copy)[0].slot,1);
}
assert.equal(quizChanges(quizzes,quizzes.slice(1))[0].slot,1);
assert.deepEqual(quizChanges([{slot:1,choices:'2x3'}],[{slot:1,choices:'2×3'}]),[]);
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({channel:'chrome'});
try {
 const course_id='concept-foundations-han',lesson=10;
 const course={id:course_id,instructor:'한태인',track:'concept',quiz_modes:['teacher'],lesson_slots:8,required_lesson_slots:5};
 const lessonRow={course_id,lesson,quiz_mode:'teacher',topic:'유리수의 곱셈',unit:'유리수',section:'확인',live_date:'2027-01-07'};
 const source=process.env.QUIZ_SNAPSHOT?JSON.parse(readFileSync(process.env.QUIZ_SNAPSHOT)).find(x=>x.course_id===course_id&&x.lesson===lesson):{id:'initial',quizzes,edits:draft};
 for (const role of ['staff','teacher','editor']){
  const page=await browser.newPage();page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('socra_admin_token','test-only'));
  const saved={...lessonRow,id:source.id,submitted_at:'2026-12-06T17:50:41Z',selected_quiz_mode:'teacher',selections:[],stage_questions:[],quizzes:source.quizzes};
  const fixtures={math_selections:quizzes.map(q=>({slot:q.slot,question_id:q.slot,course_id,lesson})),profiles:[{role:role==='editor'?'editor':'viewer'}],math_courses:[course],math_lessons:[lessonRow],math_course_members:[{course_id,team_role:role}],
   math_submissions:[saved],math_teacher_quizzes:source.edits.map(q=>({...q,course_id,lesson})),math_transfer_versions:[saved]};
  await page.route('**/*.supabase.co/**',route=>{
   if(route.request().method()!=='GET'){errors.push('unexpected write');return route.abort();}
   const name=new URL(route.request().url()).pathname.split('/').pop();
   return route.fulfill({json:fixtures[name]??[]});
  });
  await page.goto((process.env.MATH_TEST_BASE||'http://127.0.0.1:8879')+'/math-automation/');
  const board=page.locator('#progress-tracks');
  if(role!=='teacher'){
    const download=board.getByRole('button',{name:'개념탄탄 10강 퀴즈앤 엑셀 받기'});
    await board.getByText('퀴즈 3번 수정안 미제출').waitFor();
    await download.click();
    const dialog=page.locator('dialog.quiz-versions[open]');
    await dialog.waitFor();
    assert.equal(await dialog.locator('section').count(),2);
    assert.ok((await dialog.locator('section').last().innerText()).includes('-1'));
    if(process.env.QUIZ_SCREEN)await dialog.screenshot({path:process.env.QUIZ_SCREEN});
    await dialog.getByText('취소').click();
    await download.click();await dialog.waitFor();
    const event=page.waitForEvent('download');await dialog.getByText('제출본 엑셀 받기').click();
    const file=await event;
    assert.match(file.suggestedFilename(),/10강_퀴즈앤_제출본/);
    if(process.env.QUIZ_OUTPUT)await file.saveAs(process.env.QUIZ_OUTPUT);
    await download.click();await dialog.waitFor();
    saved.id='newer';
    await dialog.getByText('제출본 엑셀 받기').click();
    await page.locator('#transfer-feedback').getByText(/준비 중에 제출본이 변경/).waitFor();
    saved.id=source.id;
    await board.getByRole('button',{name:'개념탄탄 10강 열기'}).click();
  }
  await page.locator('[data-stage="quiz-one"]').click();
  await page.locator('#quiz-slots [data-slot="3"]').click();
  const prompt=page.locator('#quiz-prompt');
  const original=source.quizzes.find(q=>q.slot===3);
  assert.equal(await prompt.inputValue(),original.prompt);
  assert.equal(await page.locator('#quiz-answer').inputValue(),original.answer);
  assert.ok(await prompt.isDisabled());
  const basis=page.locator('#quiz-basis');
  await basis.getByRole('button',{name:/수정안 보기/}).click();
  assert.equal(await prompt.inputValue(),source.edits.find(q=>q.slot===3).prompt);
  assert.equal(await prompt.isDisabled(),role==='staff');
  await basis.getByRole('button',{name:'제출본 보기'}).click();
  assert.equal(await prompt.inputValue(),original.prompt);
  if(role==='teacher'){
    await page.locator('[data-stage="delivery"]').click();
    await page.locator('#submit').click();
    const confirm=page.locator('dialog.quiz-versions[open]');
    await confirm.getByText('수정안 포함해 제출').waitFor();
    await confirm.getByText('취소').click();
    await page.locator('#submit-feedback').getByText('수정본 제출을 취소했습니다.').waitFor();
    await page.locator('#submit').click();
    const other=fixtures.math_teacher_quizzes[0];
    const prior=other.prompt;
    other.prompt='동시 수정';
    await confirm.getByText('수정안 포함해 제출').click();
    await page.locator('#submit-feedback').getByText(/다른 화면에서 문항이나 제출본/).waitFor();
    other.prompt=prior;
    await page.locator('[data-stage="quiz-one"]').click();
  }
  await page.locator('#quiz-slots [data-slot="2"]').click();
  assert.equal(await basis.locator('button').count(),0);
  await page.locator('#quiz-slots [data-slot="5"]').click();
  await page.locator('#quiz-excel-note').getByText(/PPT의 05번/).waitFor();
  if(role==='teacher'){
    await prompt.fill('수'.repeat(140));
    assert.ok(await page.locator('#quiz-excel-note').isHidden());
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('Verified submitted and draft quiz comparisons, export cancellation, resubmission and staff/teacher views.');
}finally{await browser.close();}
