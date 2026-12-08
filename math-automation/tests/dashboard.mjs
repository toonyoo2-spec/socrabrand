import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser=await chromium.launch({channel:'chrome'});
const courses=['한태인','오지예'].flatMap((instructor,i)=>['concept','application'].map(track=>({
 instructor,track,id:track==='concept'?'concept-foundations-'+(i?'oh':'han'):(i?'oh-pending':'rpm-application-han'),
 quiz_modes:[track==='concept'?'teacher':i?'practice':'rpm_final'],lesson_slots:8,required_lesson_slots:5
})));
const lessons=courses.flatMap(c=>[1,2,3].map(lesson=>({course_id:c.id,lesson,topic:c.id+' '+lesson,unit:'소인수분해',section:'확인',live_date:'2026-12-07',quiz_mode:c.quiz_modes[0]})));
try{
 for(const teacher of [null,'한태인','오지예']){
  const page=await browser.newPage();page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem('socra_admin_token','test-only'));
  const assigned=courses.filter(c=>!teacher||teacher===c.instructor);
  const fixtures={profiles:[{role:teacher?'viewer':'editor'}],math_courses:assigned,
   math_course_members:assigned.map(c=>({course_id:c.id,team_role:teacher?'teacher':'staff'})),math_lessons:lessons,
   math_submissions:lessons.map((l,i)=>({...l,id:'s'+i,submitted_at:'2026-12-01T00:00:00Z',selections:[],quizzes:[],stage_questions:[]})),
   math_transfer_versions:lessons.map((l,i)=>({...l,id:'s'+i}))};
  await page.route('**/*.supabase.co/**',async route=>{
   const req=route.request(),url=new URL(req.url()),filter=url.searchParams.get('course_id'),lesson=url.searchParams.get('lesson');
   assert.equal(req.method(),'GET');
   const rows=(fixtures[url.pathname.split('/').pop()]??[]).filter(r=>(!filter || (filter.startsWith('eq.')?r.course_id===filter.slice(3):filter.slice(4,-1).split(',').includes(r.course_id)))&&(!lesson||r.lesson===Number(lesson.slice(3))));
   await route.fulfill({json:rows});
  });
  await page.goto((process.env.MATH_TEST_BASE||'http://127.0.0.1:8879')+'/math-automation/');
  if(!teacher){
   for(const name of ['한태인','오지예']){
    await page.locator('#course').selectOption(name);
    const board=page.locator('#progress-tracks');
    await board.getByRole('button',{name:'실력탄탄 2강 열기',exact:true}).waitFor();
    assert.equal(await board.locator('tbody tr').count(),4);
    const buttons=board.getByRole('button',{name:'개념 변환',exact:true});
    assert.equal(await buttons.count(),name==='한태인'?4:0);
    if(name==='한태인'){
      for(const btn of await buttons.all()){
        assert.match(await btn.evaluate(b=>b.previousElementSibling.textContent),/숙제 선정/);
        await btn.click();await page.locator('dialog[open]').getByPlaceholder('예: 1,2 또는 8-15').waitFor();
        await page.getByRole('button',{name:'닫기',exact:true}).click();
      }
    }
    await page.locator('#progress-week').selectOption('2');
    await board.getByRole('button',{name:'개념탄탄 3강 열기'}).waitFor();
    assert.equal(await buttons.count(),name==='한태인'?2:0);
    await page.locator('#progress-week').selectOption('1');
    await page.locator('#progress-transfer').click();await page.locator('#transfer-dialog[open] #transfer-preview tr').first().waitFor();
    await page.locator('#transfer-cancel').click();
    await board.getByRole('button',{name:'실력탄탄 2강 열기',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#lesson').value==='2' && document.querySelector('[data-track="application"]').getAttribute('aria-pressed')==='true');
    await page.locator('[data-stage="delivery"]').click();
   }
  }else{
   for(const track of ['application','concept']){
    await page.locator('[data-track="'+track+'"]').click();await page.locator('#lesson').selectOption('2');
    await page.waitForFunction(()=>!document.querySelector('#lesson-tools').hidden);
    assert.equal(await page.locator('[data-track="'+track+'"]').getAttribute('aria-pressed'),'true');
   }
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('Passed staff weekly tables, both instructors, teacher course switches and transfer preview.');
}finally{await browser.close();}
