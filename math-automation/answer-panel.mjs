import {linearMath} from './authored-math.mjs?v=1';
import {KOREAN_FACE} from './math-type.mjs?v=5';

const marks = '①②③④⑤';
export const panelName = 'LX_answer_panel';

export function quizAnswer(quiz) {
  const answer = String(quiz.answer ?? '').trim();
  if (!answer) throw Error('출제 문항의 정답을 확인해 주세요.');
  if (quiz.kind === 'short') return linearMath(answer);
  if (quiz.kind === 'ox') return answer;
  // Displayed single choices are renumbered. Pairs keep all original choices
  // and show a separate set of four QuizN buttons.
  const meta = quiz.book_quiz;
  if (!/^[1-5]$/.test(answer)) throw Error('객관식 정답 번호를 확인해 주세요.');
  if (meta?.mode === 'pairs') return meta.originalAnswer.map(n=>marks[n-1]).join(', ')+'\n답 버튼 '+answer;
  return marks[Number(answer)-1];
}

export async function resolveBookAnswers(items, confirmMissing) {
  const pending = new Map();
  for (const q of items) {
    if (q.projection_answer?.trim()) continue;
    const label=q.book+' '+q.label;
    const key=q.question_id ?? label;
    if (!pending.has(key)) {
      const answer=(await confirmMissing?.(q))?.trim();
      if (!answer) throw Error(label+'의 정답을 확인해 주세요.');
      pending.set(key,answer);
    }
    q.projection_answer=pending.get(key);
  }
}

// Coordinates are in the 20-inch source deck. Template import scales all
// positions and sizes together. Extend long answers to the left, never right.
export function addAnswerPanel(slide, answer) {
  const rows=String(answer ?? '').trim().split(/\r?\n/);
  if (!rows[0]) throw Error('빈 정답은 PPT에 넣을 수 없습니다.');
  const lines=rows.flatMap(row=>row.match(/.{1,24}/gu) || ['']);
  const fontSize=Math.min(34,Math.floor(220/(lines.length+1)));
  const span=Math.max(...lines.map(s=>Array.from(s).reduce((n,c)=>n+(/[ -~]/.test(c) ? .68 : 1.1),0)));
  const w=Math.max(2.128,span*fontSize/72+.52);
  slide.addText(['정답:',...lines].join('\n'),{
    objectName:panelName,x:-w-.074,y:0,w,h:4.934,fill:{color:'D9EAD3'},
    fontFace:KOREAN_FACE,fontSize,color:'000000',bold:true,lang:'ko-KR',
    margin:.14,align:'left',valign:'top',paraSpaceAfter:0,paraSpaceBefore:0,wrap:true,
  });
}
