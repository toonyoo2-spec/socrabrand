import {normalizeQuizNotation} from './math-notation.mjs?v=1';
import {mathFragment} from './authored-math.mjs?v=1';

function fingerprint(item) {
  if (!item) return null;
  const quiz=normalizeQuizNotation(item);
  return JSON.stringify(['kind','prompt','choices','answer'].map(k=>String(quiz[k]??'').replace(/\r\n/g,'\n').trim()));
}

// Compare by slot, never by database row order. A deleted slot also needs a warning.
export function quizChanges(submitted, drafts) {
  if (!submitted?.length) return [];
  const index=rows=>new Map(rows.map(q=>[q.slot,q]));
  const before=index(submitted), after=index(drafts);
  return [...new Set([...before.keys(),...after.keys()])].sort((a,b)=>a-b)
    .filter(slot=>fingerprint(before.get(slot))!==fingerprint(after.get(slot)))
    .map(slot=>({slot,submitted:before.get(slot),draft:after.get(slot)}));
}

export function changedSlots(changes){
  return changes.map(c=>c.slot+'번').join(', ');
}

function node(tag,text,cls) {
  const el=document.createElement(tag);
  if (text) el.textContent=text;
  if (cls) el.className=cls;
  return el;
}

function card(title,quiz){
  const box=node('section');
  box.append(node('strong',title));
  if(!quiz){box.append(node('p','문항 없음'));return box;}
  const q=normalizeQuizNotation(quiz);
  const body=node('p');body.append(mathFragment(q.prompt??''));box.append(body);
  if(q.kind==='choice'&&q.choices){
    const list=node('ol');
    for(const value of q.choices.split('\n')){const li=node('li');li.append(mathFragment(value));list.append(li);}
    box.append(list);
  }
  const answer=node('p','정답 ','version-answer');
  answer.append(mathFragment(String(q.answer??'')),q.kind==='choice'?'번':'');
  box.append(answer);
  return box;
}

export function comparison(change) {
  const pair=node('div',null,'quiz-comparison');
  pair.append(card('제출본 · 엑셀과 PPT',change.submitted),card('수정안 · 미제출',change.draft));
  return pair;
}

export function confirmSubmittedQuiz(title,changes,action='download'){
  const resubmit=action==='resubmit';
  const dialog=node('dialog',null,'quiz-versions');
  dialog.setAttribute('aria-label',title+' 퀴즈앤 제출본 확인');
  const close=node('button','취소'), accept=node('button',resubmit ? '수정안 포함해 제출' : '제출본 엑셀 받기','button primary');
  close.type=accept.type='button';
  const footer=node('footer');
  footer.append(close,accept);
  const content=node('div',null,'quiz-version-body');
  content.append(node('h2',title+' 퀴즈앤'),node('p',resubmit ? '아래 수정안도 함께 제출됩니다. 변경할 문제와 정답을 확인해 주세요.' : '엑셀에는 마지막 제출본이 들어갑니다. 아래 문항은 저장된 수정안과 내용이 다릅니다.'));
  for(const change of changes)content.append(node('h3',change.slot+'번 문항'),comparison(change));
  if(!resubmit)content.append(node('p','수정안을 사용하려면 선생님이 수정본을 제출한 뒤 엑셀과 PPT를 다시 생성해 주세요.'));
  dialog.append(content,footer);
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='submitted');};
    close.onclick=()=>dialog.close();
    accept.onclick=()=>dialog.close('submitted');
    dialog.showModal();
  });
}
