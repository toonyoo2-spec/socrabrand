export async function waitForHomeworkText({readPicks,readQuestions,readJobs,requestRetry,progress,
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)), now=Date.now}) {
  const deadline=now()+4*60*1000;
  const requested=new Set();
  while(true){
    const picks=await readPicks();
    if(!picks.length)return picks;
    const ids=[...new Set(picks.map(p=>p.question_id))];
    const rows=await readQuestions(ids);
    if(rows.length!==ids.length || ids.some(id=>!rows.some(q=>q.question_id===id)))throw Error('숙제 선정 목록이 변경되었습니다. 다시 반영해 주세요.');
    const missing=rows.filter(q=>!q.gothic_content?.stem?.trim());
    if(!missing.length)return picks;
    const jobs=await readJobs(missing.map(q=>q.question_id));
    const jobFor=q=>jobs.find(j=>j.question_id===q.question_id);
    const failed=missing.filter(q=>jobFor(q)?.state==='attention');
    const names=qs=>qs.map(q=>q.book+' '+q.label).join(', ');
    if(now()>=deadline)throw Error('숙제 선택은 저장됐습니다. 아직 처리 중인 문항은 잠시 후 슬라이드만 다시 반영해 주세요. '+names(missing));
    // A click can revive an exhausted job once. The server preserves queued/running claims.
    // No job may also mean that transcription completed between the two reads.
    const stalled=missing.filter(q=>!jobFor(q)||jobFor(q).state==='attention');
    if(requestRetry && stalled.some(q=>!requested.has(q.question_id))){
      stalled.forEach(q=>requested.add(q.question_id));
      progress?.('숙제 텍스트 변환 재시도 중 · '+names(stalled));
      await requestRetry();
    }else if(failed.length){
      const details=[...new Set(failed.map(q=>jobFor(q).detail).filter(Boolean))];
      throw Error('숙제 선택은 저장됐습니다. 텍스트 변환 미완료 · '+names(failed)+' · '+(details.join(' / ')||'교재 원본을 확인해 주세요.')+' 슬라이드만 다시 반영할 수 있습니다.');
    }else{
      progress?.('숙제 원문 자동 준비 중 · '+names(missing));
    }
    await sleep(2500);
  }
}
