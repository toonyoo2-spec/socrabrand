export async function waitForHomeworkText({readPicks,readQuestions,readJobs,progress,
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)), now=Date.now}) {
  const deadline=now()+4*60*1000;
  while(true){
    const picks=await readPicks();
    if(!picks.length)return picks;
    const ids=[...new Set(picks.map(p=>p.question_id))];
    const rows=await readQuestions(ids);
    if(rows.length!==ids.length)throw Error('숙제 선정 목록이 변경되었습니다. 다시 반영해 주세요.');
    const missing=rows.filter(q=>!q.gothic_content?.stem?.trim());
    if(!missing.length)return picks;
    const jobs=await readJobs(missing.map(q=>q.question_id));
    const failed=missing.filter(q=>jobs.some(j=>j.question_id===q.question_id && j.state==='attention'));
    const names=qs=>qs.map(q=>q.book+' '+q.label).join(', ');
    if(failed.length)throw Error('자동 전사를 완료하지 못했습니다. '+names(failed)+' · '+(jobs.find(j=>j.state==='attention')?.detail||'교재 원본을 확인해 주세요.'));
    if(now()>=deadline)throw Error('숙제 원문을 준비 중입니다. 선택은 저장되었습니다. 잠시 후 다시 반영해 주세요. '+names(missing));
    progress?.('숙제 원문 자동 준비 중 · '+names(missing));
    await sleep(2500);
  }
}
