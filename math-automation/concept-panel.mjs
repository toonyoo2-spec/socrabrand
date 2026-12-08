import {connectStaffGoogle} from './google-drive.mjs?v=19';
import {readDeck,sourceBlob,recognize,applyConcept} from './concept-google.mjs?v=1';
import {deckId,pageNumbers,bounds,pageSize,planConcept,requestsFor} from './concept-layout.mjs?v=2';

function el(tag,text){
  const node=document.createElement(tag);if(text)node.textContent=text;return node;
}
function label(text,control){const node=el('label',text);node.append(control);return node;}
function button(text){const b=el('button',text);b.type='button';return b;}
function link(text,id){const a=el('a',text);a.href='https://docs.google.com/presentation/d/'+id+'/edit';a.target='_blank';a.rel='noopener noreferrer';return a;}
const overlap=(a,b)=>a.x<b.x+b.w && b.x<a.x+a.w && a.y<b.y+b.h && b.y<a.y+a.h;

export function openConcept(row){
  const dialog=el('dialog');dialog.className='concept-panel';
  const heading=el('header'),intro=el('div'),title=el('h2','개념 변환');
  title.id='concept-dialog-title';dialog.setAttribute('aria-labelledby',title.id);
  intro.append(el('p',row.course.instructor+' · '+(row.course.track==='concept'?'개념탄탄':'실력탄탄')+' '+row.lesson.lesson+'강'),title);
  const url=el('input');url.type='url';url.placeholder='https://docs.google.com/presentation/d/…';
  const range=el('input');range.placeholder='예: 1,2 또는 8-15';
  const load=button('선택한 쪽 불러오기'),ocr=button('선택한 캡처 문자 읽기'),apply=button('이 PPT에 반영'),close=button('닫기');
  const status=el('p'),body=el('div'),feedback=el('p'),backup=el('p');
  status.setAttribute('role','status');feedback.setAttribute('role','status');
  heading.append(intro,close);
  const fields=el('form');fields.className='concept-fields';
  const entryActions=el('div');entryActions.className='concept-entry-actions';
  load.type='submit';load.className=apply.className='button primary';entryActions.append(load);
  fields.append(label('Google 슬라이드 URL',url),label('변환할 쪽',range),entryActions);
  const toolbar=el('div');toolbar.className='concept-actions';toolbar.append(ocr,apply);
  dialog.append(heading,fields,status,body,feedback,backup,toolbar);document.body.append(dialog);
  let deck=null,connection=null,cards=[],busy=false,finished=false;
  const ctx=document.createElement('canvas').getContext('2d');
  const measure=(s,font)=>{ctx.font='bold '+font+'pt "Noto Sans KR",sans-serif';return ctx.measureText(s).width*.75;};
  function refresh(){
    fields.inert=body.inert=busy;close.disabled=busy;
    const enabled=cards.filter(c=>c.selected.checked);
    toolbar.hidden=ocr.hidden=apply.hidden=!cards.length||finished;
    ocr.disabled=busy||!enabled.length;
    apply.disabled=busy||!enabled.length||enabled.some(c=>!c.reviewed.checked||!c.items);
  }
  function reset(){
    deck=null;cards=[];finished=false;body.replaceChildren();status.textContent=feedback.textContent='';backup.replaceChildren();refresh();
  }
  url.oninput=range.oninput=reset;
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
  async function act(fn){
    if(busy)return;busy=true;feedback.textContent='';refresh();
    try{await fn();}catch(error){feedback.textContent=error.message;}
    finally{busy=false;refresh();}
  }
  function addCard(page,number,image,region,selected){
    const card=el('section'),check=el('input'),review=el('input'),input=el('textarea'),preview=el('div'),error=el('p');
    card.className='concept-card';check.type=review.type='checkbox';check.checked=selected;input.rows=5;
    const im=el('img');im.src=image.image.contentUrl;im.alt=number+'쪽 원본 캡처';im.referrerPolicy='no-referrer';
    const columns=el('div');columns.className='concept-columns';
    const original=el('div');original.append(el('strong','원본 캡처'),im);
    const edited=el('div');preview.className='concept-preview';
    edited.append(label('변환 문구 · 문단마다 줄바꿈',input),preview,error,label('문구·수식과 배치를 확인했습니다',review));
    columns.append(original,edited);card.append(label(number+'쪽 · 이 캡처 변환',check),columns);body.append(card);
    const c={page,number,image,im,region,selected:check,reviewed:review,input,items:null};cards.push(c);
    function render(){
      review.checked=false;preview.replaceChildren();c.items=null;error.textContent='';
      try{
        c.items=planConcept(input.value,region,pageSize(deck),measure);
        for(const r of c.items){const line=el('p',r.text);line.className=r.fg==='FFE83D'?'concept-yellow':'concept-white';if(r.bg==='111111'){
          line.classList.add('example');const marker=r.text.match(/^예(?:시|제)?[:：]?/)[0];
          line.replaceChildren(el('strong',marker),document.createTextNode(r.text.slice(marker.length)));
        }preview.append(line);}
      }catch(e){if(input.value.trim())error.textContent=e.message;}
      refresh();
    }
    input.oninput=render;review.onchange=refresh;check.onchange=refresh;
  }
  fields.onsubmit=event=>{event.preventDefault();return act(async()=>{
    reset();const id=deckId(url.value);
    pageNumbers(range.value,10000);
    connection=await connectStaffGoogle('https://www.googleapis.com/auth/drive');
    deck=await readDeck(connection,id);
    for(const n of pageNumbers(range.value,deck.slides.length)){
      const page=deck.slides[n-1],elements=page.pageElements||[];
      const candidates=elements.flatMap((image,i)=>{
        if(!image.image)return [];
        const region=bounds(image);if(!region||region.w<40||region.h<15)return [];
        if(elements.slice(i+1).some(other=>{const b=bounds(other);return !b||overlap(region,b);}))return [];
        return [{image,region}];
      });
      if(!candidates.length)body.append(el('p',n+'쪽 · 단독으로 교체할 수 있는 캡처가 없습니다.'));
      for(const c of candidates)addCard(page,n,c.image,c.region,candidates.length===1);
    }
    status.textContent=deck.title+' · 변환할 캡처를 선택하세요. 그림과 수식은 원본과 대조해 주세요.';
  });
  };
  ocr.onclick=()=>act(async()=>{
    const errors=[];
    for(const c of cards.filter(c=>c.selected.checked&&!c.input.value.trim())){
      feedback.textContent='캡처에서 문자를 읽고 있습니다…';
      try{
        const blob=await sourceBlob(c.image.image,connection,deck,c.number,c.region);
        const local=URL.createObjectURL(blob);c.im.onload=()=>URL.revokeObjectURL(local);c.im.src=local;
        c.input.value=await recognize(connection,blob);c.input.oninput();
      }
      catch(e){errors.push(e.message);}
    }
    feedback.textContent=errors.length?'일부 캡처를 읽지 못했습니다. 직접 입력하거나 선택을 해제해 주세요. '+errors[0]:'원본과 문구를 비교하고 각 캡처의 확인란을 선택해 주세요.';
  });
  apply.onclick=()=>act(async()=>{
    const chosen=cards.filter(c=>c.selected.checked);
    if(!chosen.length||chosen.some(c=>!c.reviewed.checked||!c.items))throw Error('선택한 캡처를 확인해 주세요.');
    const requests=chosen.flatMap(c=>requestsFor(c.page.objectId,c.image.objectId,c.region,c.items));
    await applyConcept(connection,deck,requests,id=>backup.replaceChildren(link('변환 전 백업 열기',id)));
    finished=true;body.replaceChildren();cards=[];feedback.replaceChildren(el('span',chosen.length+'개 캡처를 반영했습니다. '),link('수업용 PPT 열기',deck.presentationId));
  });
  refresh();dialog.showModal();url.focus();
}
