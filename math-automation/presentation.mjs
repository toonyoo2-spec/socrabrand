import {bookQuestions} from './lesson-text.mjs?v=1';
import {typeRuns,loadLessonFonts,KOREAN_FACE,NUMBER_SCALE} from './math-type.mjs?v=5';
import {addGothicQuestion} from './gothic-question.mjs?v=12';
import {fillTemplate} from './template-slides.mjs?v=6';
import {addAnswerPanel,quizAnswer,resolveBookAnswers} from './answer-panel.mjs?v=1';
import { closingRegion } from './closing-regions.mjs';
import {quizPlan, quizWorkbook} from './quizn-export.mjs?v=2';
import {addEchoScenes} from './intro.mjs?v=5';
import {normalizeQuizNotation} from './math-notation.mjs?v=1';
import {mathParts,mathFragment,linearMath} from './authored-math.mjs?v=1';
const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const DARK = '111111';
const FONT = KOREAN_FACE;
const SLIDE_WIDTH = 20;
const SLIDE_MARGIN = .625;
let library;
const badges = {
  concept: { fill:'162014', line:'3E6134', divider:'527550', width:2.074, height:.479 },
  key: { fill:'132022', line:'386269', divider:'4E747B', width:1.826, height:.479 },
  exam: { fill:'141C28', line:'37587A', divider:'53769A', width:2.198, height:.38 },
  closing: { fill:'231B33', line:'60527E', divider:'8874A8', width:2.074, height:.42 },
};
export function loadPptx() {
  if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS);
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/pptxgen-4.0.1.js', import.meta.url).href;
    script.onload = () => window.PptxGenJS ? resolve(window.PptxGenJS) : reject(Error('PPT 기능을 열지 못했습니다.'));
    script.onerror = () => reject(Error('PPT 기능을 열지 못했습니다.'));
    document.head.append(script);
  }).catch(error => { library = null; throw error; });
  return library;
}

function equationRuns(value) {
  const lines = value.replaceAll('⁄', '/').split('\n');
  return lines.flatMap((line, index) => {
    const runs = [];
    let start = 0;
    for (const match of line.matchAll(/\^\{([^{}]{1,60})\}/g)) {
      if (match.index > start) runs.push(...typeRuns(line.slice(start, match.index)));
      runs.push(...typeRuns(match[1]).map(r=>({...r,options:{...r.options,superscript:true}})));
      start = match.index + match[0].length;
    }
    if (start < line.length || !runs.length) runs.push(...typeRuns(line.slice(start) || ' '));
    if (index < lines.length - 1) {
      const last = runs.at(-1);
      last.options = { ...last.options, breakLine:true };
    }
    return runs;
  });
}

// One native text box keeps the entire heading on a single baseline.
const HEADER_Y = .62;
const BODY_TOP = 1.65;
// The reference deck reserves the right-hand side for live writing.
const BODY_WIDTH = 10.31;
const BODY_HEIGHT = 6.5;
const CIRCLED = '①②③④⑤';

async function frame(deck, label, source, style, book, largeQuiz=false) {
  const slide = deck.addSlide();
  slide.background = { color:DARK };
  const kind = book === '개념원리' && (
    label === '개념원리 확인하기' ? 'concept' : label.startsWith('핵심문제') ? 'key' :
    label.includes('시험에 나온다') ? 'exam' : label === '중단원 마무리하기' ? 'closing' : null
  );
  const theme = badges[kind] ?? (style === 'teacher'
    ? { fill:'352A13', line:'88692F', divider:'B39754' }
    : { fill:'231B33', line:'60527E', divider:'8874A8' });
  const ctx = document.createElement('canvas').getContext('2d');
  const measure = (value, size) => {
    ctx.font = 'bold ' + size * 96 / 72 + 'px "' + FONT + '", sans-serif';
    return ctx.measureText(value).width / 96;
  };
  const height = largeQuiz ? .89 : .635;
  const width = Math.min(BODY_WIDTH, .58 + 1.12 * (measure(label,largeQuiz?36:16) + measure('   |   '+source,largeQuiz?36:19)));
  slide.addShape(deck.ShapeType.roundRect, {x:SLIDE_MARGIN,y:HEADER_Y,w:width,h:height,
    rectRadius:.08,radius:.08,line:{color:theme.line,width:1},fill:{color:theme.fill}});
  slide.addText([
    {text:label, options:{fontSize:largeQuiz?36:16,color:kind==='closing'?'D8C4F4':'E4E8ED'}},
    {text:'   |   ', options:{fontSize:largeQuiz?36:16,color:theme.divider}},
    {text:source, options:{fontSize:largeQuiz?36:19,color:'FFFFFF'}}
  ].flatMap(({text,options})=>typeRuns(text,false).map(r=>({...r,options:{...r.options,...options}}))), {x:SLIDE_MARGIN+.12,y:HEADER_Y,w:width-.24,h:height,margin:0,fontFace:FONT,bold:true,
      valign:'mid',align:'left',wrap:false,fit:'shrink',lang:'ko-KR'});
  return slide;
}

function bookSource(question, hasPrintedNumber) {
  return [question.book, hasPrintedNumber && question.page ? question.page + 'p' : question.label].filter(Boolean).join(' ');
}

function printedCrop(question) {
  const crop = question.projection_layout?.bounds ?? question.slide_crop;
  // On RPM p17 the preceding section rule ends just above the printed 0097.
  if (crop && question.preview_book === 'rpm-student' && question.page === 17 && /0097번$/.test(question.label)) {
    return [crop[0], Math.max(crop[1], .1045), crop[2], crop[3]];
  }
  return crop;
}

function paintProblem(image, crop, paper = false) {
  if (!Array.isArray(crop) || crop.length !== 4 ||
      !crop.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw Error('문항 이미지 범위를 확인해 주세요.');
  }
  const [left, top, right, bottom] = crop;
  const x = Math.round(left * image.width), y = Math.round(top * image.height);
  const w = Math.round(right * image.width) - x, h = Math.round(bottom * image.height) - y;
  if (w < 8 || h < 8) {
    throw Error('문항 자르기 영역을 확인해 주세요.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, x, y, w, h, 0, 0, w, h);
  const ink = context.getImageData(0, 0, w, h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let i = 0; i < ink.data.length; i += 4) {
    const r = ink.data[i], g = ink.data[i + 1], b = ink.data[i + 2];
    // Invert ink lightness while preserving hue. Coverage stays continuous at antialiased edges.
    const hi = Math.max(r, g, b);
    const lo = Math.min(r, g, b);
    if (lo < 233) {
      const px = (i / 4) % w, py = Math.floor(i / 4 / w);
      minX = Math.min(px,minX); maxX = Math.max(px,maxX); minY = Math.min(py,minY); maxY = Math.max(py,maxY);
    }
    if (paper) continue;
    for (let channel = 0; channel < 3; channel++) {
      const coverage = (255 - hi + ink.data[i + channel] - lo) / 255;
      ink.data[i + channel] = 17 + 238 * Math.pow(coverage, .72);
    }
  }
  if (!paper) context.putImageData(ink, 0, 0);
  if (maxX < minX || maxY < minY) throw Error('문항 이미지 안에서 내용을 확인하지 못했습니다.');
  const pad = 5;
  const trimmed = document.createElement('canvas');
  trimmed.width = maxX - minX + 1 + 2 * pad;
  trimmed.height = maxY - minY + 1 + 2 * pad;
  const out = trimmed.getContext('2d');
  out.fillStyle = paper ? '#fff' : '#' + DARK;
  out.fillRect(0, 0, trimmed.width, trimmed.height);
  out.drawImage(canvas, minX, minY, trimmed.width - 2 * pad, trimmed.height - 2 * pad,
    pad, pad, trimmed.width - 2 * pad, trimmed.height - 2 * pad);
  return trimmed;
}

// Check the actual source pixels at the printed number and optional textbook marker.
function checkClosingPrint(page, region) {
  if (Math.abs(page.width / page.height - 609.45 / 807.87) > .012) {
    throw Error('학생용 교재의 쪽 비율이 달라 문항 위치를 확인해야 합니다.');
  }
  const sample = document.createElement('canvas');
  sample.width = 48; sample.height = 32;
  const ctx = sample.getContext('2d', {willReadFrequently:true});
  for (const box of [region.number, region.tag].filter(Boolean)) {
    const [l,t,r,b] = box;
    ctx.drawImage(page,l*page.width,t*page.height,(r-l)*page.width,(b-t)*page.height,0,0,48,32);
    const pixels = ctx.getImageData(0,0,48,32).data;
    let ink = 0;
    for (let i=0;i<pixels.length;i+=4) {
      if (Math.min(pixels[i],pixels[i+1],pixels[i+2])<200) ink++;
    }
    if (ink < 16) throw Error('문항 번호나 교재 표식을 원본에서 확인할 수 없습니다.');
  }
}

function convertedPage(original, meta, masks = []) {
  if (!meta?.erase && !masks.length) return original;
  const page = document.createElement('canvas');
  page.width = original.width;
  page.height = original.height;
  const ctx = page.getContext('2d');
  ctx.drawImage(original, 0, 0);
  const pixels = ([x0,y0,x1,y1]) => [x0*page.width,y0*page.height,(x1-x0)*page.width,(y1-y0)*page.height];
  ctx.fillStyle = '#fff';
  for (const mask of masks) ctx.fillRect(...pixels(mask));
  if (meta?.erase) ctx.fillRect(...pixels(meta.erase));
  if (meta?.replaceNumber) {
    const [from, to] = meta.replaceNumber.map(pixels);
    ctx.fillRect(...to);
    ctx.drawImage(original, ...from, ...to);
  }
  return page;
}

function combine(panels, gap, horizontal = false, alignBottom = false, background = '#' + DARK) {
  if (panels.length === 1) return panels[0];
  const canvas = document.createElement('canvas');
  const widths = panels.map(p => p.width), heights = panels.map(p => p.height);
  const sum = values => values.reduce((a,b) => a+b,0) + gap*(panels.length-1);
  canvas.width = horizontal ? sum(widths) : Math.max(...widths);
  canvas.height = horizontal ? Math.max(...heights) : sum(heights);
  const ctx = canvas.getContext('2d'); ctx.fillStyle=background; ctx.fillRect(0,0,canvas.width,canvas.height);
  let offset = 0;
  for (const panel of panels) {
    const y = horizontal ? (alignBottom ? canvas.height-panel.height : (canvas.height-panel.height)/2) : offset;
    ctx.drawImage(panel,horizontal ? offset : 0,y);
    offset += (horizontal ? panel.width : panel.height) + gap;
  }
  return canvas;
}

function textPanel(value, size, paper = false) {
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  const font='bold '+size+'px "'+FONT+'", sans-serif';
  ctx.font=font;
  canvas.width=Math.ceil(ctx.measureText(value).width)+10;
  canvas.height=Math.ceil(size*1.52);
  ctx.fillStyle=paper?'#fff':'#'+DARK;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.font=font;ctx.fillStyle=paper?'#111':'#fff';ctx.textBaseline='middle';ctx.fillText(value,4,canvas.height/2);
  return canvas;
}

function pairIndices(quiz) {
  const rows=quiz.choices.split('\n').map(choice=>choice.split(/\s*·\s*/).map(value=>Array.from(CIRCLED).indexOf(value)));
  if (rows.length!==4 || rows.some(row=>row.length<2 || row.some(i=>i<0))) throw Error('묶음 보기 네 개를 확인해 주세요.');
  return rows;
}

function pairPanel(page, quiz, layout, paper = false) {
  const label = (value, size) => textPanel(value, size, paper);
  const join = (parts, gap, horizontal) => combine(parts, gap, horizontal, false, paper ? '#fff' : '#' + DARK);
  const rows=pairIndices(quiz);
  const size=Math.round(page.width*.018), gap=Math.round(size*.38);
  if (layout.question && layout.values?.length===5) {
    const lines=rows.map((row,i)=>label(CIRCLED[i]+'   '+row.map(j=>layout.values[j]).join(',   '),size));
    return join([label(layout.question, size), ...lines],gap);
  }
  const {stem,cells,markers}=layout.pairs;
  const question=paintProblem(page,stem,paper);
  const cleaned=document.createElement('canvas');cleaned.width=page.width;cleaned.height=page.height;
  const ctx=cleaned.getContext('2d');ctx.drawImage(page,0,0);ctx.fillStyle='#fff';
  for(const [l,t,r,b] of markers)ctx.fillRect(l*page.width,t*page.height,(r-l)*page.width,(b-t)*page.height);
  const values=cells.map(cell=>paintProblem(cleaned,cell,paper));
  const separator=label('·',size);
  const lines=rows.map((row,i)=>{
    const parts=[label(CIRCLED[i],size)];
    row.forEach((v,j)=>{if(j)parts.push(separator); if(layout.pairs.graphReferences)parts.push(label('그래프 '+CIRCLED[v],size*.86)); parts.push(values[v]);});
    return join(parts,gap,true);
  });
  return join([question,label('해당하는 항목을 묶은 보기를 하나 고르세요.',size*.83),...lines],gap);
}

export async function bookQuizPreview(question, loadImage, paper = false) {
  if (paper) return paperQuizImage(question,loadImage);
  return (await projectionProblem(question, loadImage)).canvas;
}

async function projectionProblem(question, loadImage) {
  const quiz=question.quiz_override, meta=quiz?.book_quiz, layout=question.projection_layout ?? {};
  const image=await createImageBitmap(await loadImage(meta ? {...question,projection_asset:null} : question));
  try {
    let canvas, parts;
    let scale=.025 * 1075 / image.width;
    if (question.projection_asset && !meta) {
      canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
      canvas.getContext('2d').drawImage(image,0,0);scale=1/125;
    } else {
      if (image.width<2200) throw Error('발표용 원본 해상도가 부족합니다. 교재 쪽을 확인해 주세요.');
      const region=closingRegion(question);
      if (region) checkClosingPrint(image,region);
      const page=convertedPage(image,meta,region?.erase);
      const gap=Math.round(.011*image.width);
      if (meta?.mode==='pairs') {
        if (!layout.pairs) throw Error('묶음 보기의 원본 위치를 확인해 주세요.');
        canvas=pairPanel(page,quiz,layout);
      } else if (!region && layout.stemRows?.length && layout.body && !question.bundle_parts && !question.slide_prompt_crop) {
        const stem=combine(layout.stemRows.map(r=>paintProblem(page,r)),0,true,true);
        parts=[stem, paintProblem(page,layout.body)];
        canvas=combine(parts,gap);
      } else {
        const parts=question.bundle_parts ?? [question.slide_prompt_crop, meta?.crop ?? region?.bounds ?? printedCrop(question)].filter(Boolean);
        if (!parts.length) throw Error('문항 이미지 범위가 없습니다.');
        canvas=combine(parts.map(r=>paintProblem(page,r)),gap);
      }
      if (meta?.mode==='diagram') {
        const options=meta.retained?.map((v,i)=>CIRCLED[i]+'  그래프 '+CIRCLED[v-1]);
        if (options?.length!==4) throw Error('그래프 보기를 확인해 주세요.');
        canvas=combine([canvas,textPanel(options.join('      '),Math.round(image.width*.016))],gap);
      }
    }
    return {canvas, scale, parts};
  } finally {image.close();}
}

async function placeQuiz(slide, quiz, largeQuiz=false) {
  const options = quiz.kind === 'choice' ? quiz.choices.split('\n') : [];
  if (quiz.kind === 'choice' && (![4,5].includes(options.length) || options.some(choice => !choice.trim()) || !(Number(quiz.answer)>=1 && Number(quiz.answer)<=options.length))) {
    throw Error('객관식 문항의 보기 4개와 정답을 확인해 주세요.');
  }
  const choices = options.length ? '\n\n' + options.map((choice, index) => (index + 1) + '. ' + choice).join('\n')
    : quiz.kind === 'ox' ? '\n\nO   /   X' : '';
  const body=quiz.prompt + choices;
  if(mathParts(body).some(part=>typeof part!=='string')){
    await addGothicQuestion(slide,{authoredQuiz:true,label:'직접 출제',gothic_content:{stem:body}});
  }else slide.addText(equationRuns(body).map(run=>run.number ? {...run,options:{...run.options,fontSize:(largeQuiz?40:26)*NUMBER_SCALE}} : run), {
    x: SLIDE_MARGIN, y: BODY_TOP + .42, w: largeQuiz ? 14.4 : BODY_WIDTH, h: largeQuiz ? 7.85 : BODY_HEIGHT, color: 'FFFFFF', margin: 0, valign: 'top', fontFace: FONT,
    fontSize: largeQuiz ? 40 : 26, bold: true, lang: 'ko-KR', fit: 'shrink', breakLine: false,
  });
  slide.addNotes('정답 ' + quiz.answer);
}

function addLessonIntro(deck, intro) {
  for (const [index, data] of intro.images.entries()) {
    const slide = deck.addSlide();
    slide.background = { color: '000000' };
    slide.addImage({ data, x: 0, y: 0, w: SLIDE_WIDTH, h: 11.25,
      altText: ['수업 표지', '숙제 체크', '오늘의 퀴즈', '에코의 학습 보드'][index] });
    if (index !== 3) continue;
    slide.addText('오늘의 학습 내용', {
      x: 4.28, y: 1.91, w: 3.57, h: .79, fontFace: FONT, fontSize: 22,
      color: 'FFFFFF', bold: true, align: 'center', valign: 'mid', margin: 0, fit: 'shrink',
    });
    slide.addText(typeRuns(intro.topic), {
      x: 3.85, y: 4.05, w: 12.3, h: 4.42, fontFace: FONT, fontSize: 65,
      color: 'FFFFFF', bold: true, align: 'center', valign: 'mid', margin: .08,
      fit: 'shrink', breakLine: false, lang: 'ko-KR',
    });
  }
}

// Google Slides swaps any face it does not serve (Pretendard became Arial), which
// moves every line measured in the browser. Refuse such a deck instead of saving it.
export const SLIDES_FACES = [KOREAN_FACE, 'Lora', 'STIX Two Math'];
// The right strip and bottom band of the projector screen are covered (camera, controls).
export const SAFE_AREA = {right:.765, bottom:.91};
async function assertSlidesFonts(bytes) {
  const zip = await window.JSZip.loadAsync(bytes), found = new Set();
  const size = (await zip.file('ppt/presentation.xml').async('string')).match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  const [maxX, maxY] = [Number(size[1]) * SAFE_AREA.right, Number(size[2]) * SAFE_AREA.bottom];
  for (const name of Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const xml = await zip.file(name).async('string');
    for (const [,face] of xml.matchAll(/typeface="([^"]+)"/g)) found.add(face);
    for (const [,x,y,cx,cy] of xml.matchAll(/<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/g)) {
      if (Number(x) + Number(cx) > maxX + 1 || Number(y) + Number(cy) > maxY + 1) {
        throw Error(name.match(/\d+/)[0] + '번째 생성 슬라이드가 화면 가림 영역(오른쪽·아래)에 걸려 PPT를 만들지 않았습니다.');
      }
    }
  }
  const other = [...found].filter(face => !SLIDES_FACES.includes(face));
  if (other.length) throw Error('Google 슬라이드에 없는 글꼴('+other.join(', ')+')이 들어 있어 PPT를 만들지 않았습니다.');
}

export async function buildPresentation({
  title, intro, templateBytes, confirmMissing, topic, nextTopic, onSlideOrder, onPageKeys, picks, quizzes, appendix, homework=[], conceptFive=false, stageLabel = '퀴즈앤 ② · 교사부록', quizLabel = '퀴즈앤 ①',
}, loadImage) {
  const books = bookQuestions(picks,appendix);
  const missing = books.filter(q => !q.gothic_content?.stem?.trim());
  if (missing.length) {
    throw Error('교재 문항의 텍스트 전사가 필요합니다. '+missing.map(q=>bookSource(q,false)).join(', '));
  }
  const missingHomework = homework.filter(q => !q.gothic_content?.stem?.trim());
  if (missingHomework.length) {
    const labels = missingHomework.map(q => bookSource(q, false)).join(', ');
    throw Error('숙제 문항의 텍스트 전사가 필요합니다. ' + labels + ' · LX팀에서 해당 문항의 전사를 확인한 뒤 다시 반영해 주세요.');
  }
  await resolveBookAnswers([...books,...homework],confirmMissing);
  await loadLessonFonts();
  const Pptx = await loadPptx();
  const deck = new Pptx();
  deck.defineLayout({ name:'PROJECTION', width:SLIDE_WIDTH, height:11.25 });
  deck.layout = 'PROJECTION';
  deck.title = title;
  deck.author = 'Socra LX팀';
  deck.lang = 'ko-KR';
  if (!templateBytes && intro?.scenes) await addEchoScenes(deck, intro.scenes);
  else if (!templateBytes && intro) addLessonIntro(deck, intro);

  for (const question of picks) {
    const slide = await frame(deck, question.section, bookSource(question,false)+(question.gothic_content?.tag && !question.label.includes(question.gothic_content.tag)?' · '+question.gothic_content.tag:''), 'lesson', question.book);
    await addGothicQuestion(slide, question, loadImage);
    addAnswerPanel(slide,question.projection_answer);
    slide.addNotes('수업 문항 ' + question.slot + '번 · ' + question.book + ' ' + question.label);
  }
  for (const [i,{q,quiz}] of orderedQuizItems(quizzes,appendix).entries()) {
    const number = String(i+1).padStart(2,'0');
    if (quiz && !q?.custom) quizPlan(quiz,q?.projection_layout);
    const source = q?.custom ? quiz.source : q ? bookSource(q,false) : '';
    const slide = await frame(deck, q?.pptOnly ? q.stageLabel : q?.stage_mode==='practice' ? '실전 스테이지' : (q ? (q.quizOne ? '퀴즈앤 1' : '퀴즈앤 2') : '퀴즈앤 1'),
      number+'번'+(source?' · '+source:''), !q || q.quizOne ? 'teacher' : 'appendix',undefined,conceptFive);
    if (q && (!quiz || quiz.book_quiz)) await addGothicQuestion(slide,q,loadImage);
    else await placeQuiz(slide,{kind:'choice',...quiz},conceptFive);
    addAnswerPanel(slide,quiz ? quizAnswer(quiz) : q.projection_answer);
    if (q && quiz?.book_quiz) slide.addNotes('퀴즈 '+number+'번 · 정답 '+quiz.answer);
  }
  for (const q of homework) {
    const source = [bookSource(q, false), q.gothic_content.tag].filter(Boolean).join(' · ');
    const slide = await frame(deck, '숙제 풀이', source, 'lesson', q.book);
    await addGothicQuestion(slide, q, loadImage);
    addAnswerPanel(slide,q.projection_answer);
  }
  const generated=await deck.write({outputType:'arraybuffer',compression:true});
  await assertSlidesFonts(generated);
  if(templateBytes) return fillTemplate(templateBytes,generated,picks,orderedQuizItems(quizzes,appendix),topic,nextTopic,title,onSlideOrder,homework,conceptFive);
  onPageKeys?.([
    ...(intro?.scenes ?? intro?.images ?? []).map((s,i)=>'intro-'+(s.art ?? i)),
    ...picks.map(q=>'pick-'+q.slot),
    ...orderedQuizItems(quizzes,appendix).map(q=>'quiz-'+q.group+'-'+q.slot),
    ...homework.map(q=>'homework-'+q.slot)
  ]);
  return new Blob([generated],{type:MIME});
}

// QuizN text questions use the same exponent notation as slides. Wrap before
// drawing so long Korean prompts and narrow superscripts keep their full extent.
async function writtenQuizImage(quiz){
  await loadLessonFonts();
  const choices=(quiz.kind??'choice')==='choice' ? (quiz.choices??'').split('\n').map((v,i)=>CIRCLED[i]+' '+v) : [];
  const root=document.createElement('div');
  root.style.cssText='position:fixed;left:-5000px;top:0;visibility:hidden;width:max-content;max-width:1360px;overflow-wrap:anywhere;white-space:pre-wrap;font:700 40px "'+FONT+'";line-height:1.45';
  root.append(mathFragment([quiz.prompt,...choices].join('\n\n')));
  document.body.append(root);
  try{
    const box=root.getBoundingClientRect(),canvas=document.createElement('canvas'),pad=32;
    canvas.width=Math.ceil(box.width)+2*pad;canvas.height=Math.ceil(box.height)+2*pad;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#111';ctx.textBaseline='middle';
    for(const bar of root.querySelectorAll('[data-rule]')){
      const r=bar.getBoundingClientRect();ctx.fillRect(pad+r.left-box.left,pad+r.bottom-box.top-2,r.width,2);
    }
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),range=document.createRange();
    const segments=new Intl.Segmenter('ko',{granularity:'grapheme'});
    while(walker.nextNode()){
      const t=walker.currentNode,style=getComputedStyle(t.parentElement);
      ctx.font=style.fontStyle+' '+style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      for(const {segment,index} of segments.segment(t.data)){
        if(!segment.trim())continue;
        range.setStart(t,index);range.setEnd(t,index+segment.length);
        const r=range.getBoundingClientRect();ctx.fillText(segment,pad+r.left-box.left,pad+r.top-box.top+r.height/2);
      }
    }
    return canvas;
  }finally{root.remove();}
}

async function paperQuizImage(question, loadPage) {
  const quiz = question.quiz_override, meta = quiz?.book_quiz;
  if (quiz && !meta) return writtenQuizImage(quiz);
  const page = await createImageBitmap(await loadPage({...question,projection_asset:null}));
  try {
    if (page.width < 2200) throw Error('고해상도 교재 원본을 확인해 주세요.');
    const layout = question.projection_layout ?? {};
    const closing = closingRegion(question);
    if (closing) checkClosingPrint(page,closing);
    const original = convertedPage(page,meta,closing?.erase);
    if (meta?.mode === 'pairs') return pairPanel(original,quiz,layout,true);
    const regions = question.bundle_parts ?? [question.slide_prompt_crop,meta?.crop ?? closing?.bounds ?? printedCrop(question)].filter(Boolean);
    if (!regions.length) throw Error('문제 영역을 찾지 못했습니다.');
    const panels = regions.map(region => paintProblem(original,region,true));
    if (meta?.mode === 'diagram') {
      const labels = meta.retained.map((v,i)=>CIRCLED[i]+' 그래프 '+CIRCLED[v-1]);
      panels.push(textPanel(labels.join('      '), Math.round(page.width*.016),true));
    }
    return combine(panels,Math.round(.011*page.width),false,false,'#fff');
  } finally {page.close();}
}

// Kept for callers that still import the old name; the rule now covers every quiz field.
export const normalizeFactorChoices = normalizeQuizNotation;

function orderedQuizItems(written, questions) {
  const items = [
    ...written.map(quiz => ({quiz:normalizeQuizNotation(quiz),group:1,slot:quiz.slot})),
    ...questions.map(original => {
      const quiz = normalizeQuizNotation(original.quiz_override);
      const q = quiz === original.quiz_override ? original : {...original, quiz_override:quiz};
      return {q,quiz,group:q.quizOne ? 1 : 2,slot:q.slot};
    }),
  ].sort((a,b) => a.group-b.group || a.slot-b.slot);
  const slots=new Set();
  for (const {group,slot} of items) {
    const key=group+'-'+slot;
    if (!Number.isInteger(slot) || slot<1 || slots.has(key)) throw Error('제출본의 퀴즈 번호를 확인해 주세요.');
    slots.add(key);
  }
  return items;
}

export function writtenQuizText(prompt) {
  const text=linearMath(prompt?.trim()??'');
  return text.length<=140 ? text : '';
}

export async function quizExcel(written, questions, loadPage, reviewMissing) {
  const items=orderedQuizItems(written,questions);
  if (!items.length || items.length>100) throw Error('제출된 퀴즈 문항 수를 확인해 주세요.');
  await loadPptx();
  let geometry;
  if (questions.some(q=>q.quiz_override?.book_quiz?.mode==='single')) {
    const response=await fetch(new URL('./quizn-layout.json?v=1',import.meta.url));
    if (!response.ok) throw Error('교재 보기 데이터를 불러오지 못했습니다.');
    geometry=await response.json();
  }
  const entries=[];
  for (const [idx,{q,quiz,slot}] of items.entries()) {
    const number=String(idx+1).padStart(2,'0');
    try {
      const five=q?.custom && quiz.kind==='choice';
      let plan=five ? {type:'단답형',buttons:[],answer:String(quiz.answer)} : quizPlan(quiz,q?.projection_layout,geometry?.numbers[q?.question_id]);
      if (!plan) {
        if (!reviewMissing) throw Error('제출본에 정답이 없습니다.');
        plan=(await reviewMissing(q,await paperQuizImage(q,loadPage),number)).plan;
      }
      const prompt=quiz && !quiz.book_quiz ? writtenQuizText(quiz.prompt) : '';
      const question=five ? number+'번 · PPT의 다섯 보기 중 정답 번호를 입력하세요.' : number+'번 · '+(prompt ? prompt : 'PPT의 '+number+'번 퀴즈를 보고 답하세요.');
      const seconds=!q ? [30,30,60,60,120][slot-1] : slot===(['rpm_pro','practice'].includes(q.stage_mode) ? 2 : 3) ? 180 : 120;
      entries.push({plan,question,seconds:seconds ?? '제한없음'});
    } catch(error) {
      if (error.name==='AbortError') throw error;
      throw Error(number+'번 · '+error.message,{cause:error});
    }
  }
  return new Blob([await quizWorkbook(entries)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
