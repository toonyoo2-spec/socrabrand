// Written quizzes are rendered from their own prompt. Han's PPT-only track
// always uses the original five-choice question, even with a saved quiz edit.
export function bookQuestions(picks, appendix, pptOnly=false) {
  return [...picks, ...appendix.filter(q => pptOnly || !q.quiz_override || q.quiz_override.book_quiz)];
}

export async function waitForLessonText({questions,readQuestions,readReview,requestReview,progress,
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)), now=Date.now}) {
  const ids=[...new Set(questions.map(q=>q.question_id))];
  if (!ids.length) return;
  const deadline=now()+4*60*1000;
  let requested=false;
  while (true) {
    const rows=await readQuestions(ids);
    if (ids.some(id=>id==null || !rows.some(q=>q.question_id===id))) {
      throw Error('제출한 교재 문항을 찾지 못했습니다. 수업 문항을 다시 확인해 주세요.');
    }
    const missing=rows.filter(q=>!q.gothic_content?.stem?.trim());
    if (!missing.length) return;
    const names=missing.map(q=>q.book+' '+q.label).join(', ');
    if (now()>=deadline) throw Error('교재 문항의 텍스트 변환을 기다리고 있습니다. 잠시 후 다시 시도해 주세요. '+names);
    const review=await readReview();
    if (!['queued','running'].includes(review?.status)) {
      if (requested) throw Error('텍스트 변환을 완료하지 못해 PPT를 만들지 않았습니다. '+names+' · '+(review?.detail||'문항 원본을 확인해 주세요.'));
      requested=true;
      await requestReview();
    }
    progress?.('교재 문항 텍스트 변환 중 · '+(ids.length-missing.length)+'/'+ids.length+' · '+names);
    await sleep(2500);
  }
}
