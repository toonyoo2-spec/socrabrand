import {connectStaffGoogle} from './google-drive.mjs?v=19';
import {readDeck,sourceBlob,recognize,applyConcept} from './concept-google.mjs?v=4';
import {deckId,pageNumbers,bounds,pageSize,planConcept,requestsFor,conceptOnly,beamPages,beamRequests} from './concept-layout.mjs?v=3';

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
  const load=button('변환하기'),apply=button('이 PPT에 반영'),close=button('닫기');
  const status=el('p'),body=el('div'),feedback=el('p'),backup=el('p');
  status.setAttribute('role','status');feedback.setAttribute('role','status');
  heading.append(intro,close);
  const fields=el('form');fields.className='concept-fields';
  const entryActions=el('div');entryActions.className='concept-entry-actions';
  load.type='submit';load.className=apply.className='button primary';entryActions.append(load);
  fields.append(label('Google 슬라이드 URL',url),label('변환할 쪽',range),entryActions);
  const toolbar=el('div');toolbar.className='concept-actions';toolbar.append(apply);
  dialog.append(heading,fields,status,body,feedback,backup,toolbar);document.body.append(dialog);
  let deck=null,connection=null,cards=[],busy=false,finished=false;
  const ctx=document.createElement('canvas').getContext('2d');
  const measure=(s,font)=>{ctx.font='bold '+font+'pt "Noto Sans KR",sans-serif';return ctx.measureText(s).width*.75;};
  function refresh(){
    fields.inert=body.inert=busy;close.disabled=busy;
    const enabled=cards.filter(c=>c.selected.checked);
    toolbar.hidden=!cards.length||finished;
    apply.disabled=busy||!enabled.length||enabled.some(c=>!c.items);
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
  async function addCard(page,number,image,region,onlyImage){
    const card=el('section'),check=el('input'),preview=el('div');
    card.className='concept-card';check.type='checkbox';check.checked=onlyImage;
    card.append(onlyImage?el('h3',number+'쪽'):label(number+'쪽 · 이 캡처 반영',check));
    const im=el('img');im.src=image.image.contentUrl;im.alt=number+'쪽 원본 캡처';im.referrerPolicy='no-referrer';
    const columns=el('div');columns.className='concept-columns';
    const original=el('div');original.append(el('strong','원본 캡처'),im);
    const edited=el('div');preview.className='concept-preview';
    edited.append(el('strong','빔용 슬라이드 미리보기'),preview);
    columns.append(original,edited);card.append(columns);body.append(card);
    const c={page,image,region,selected:check,items:null};cards.push(c);
    check.onchange=refresh;
    try{
      const blob=await sourceBlob(image.image,connection,deck,number,region);
      const local=URL.createObjectURL(blob);im.onload=im.onerror=()=>URL.revokeObjectURL(local);im.src=local;
      const text=await recognize(connection,blob);
      const items=planConcept(text,region,pageSize(deck),measure);
      for(const item of items){
        const line=el('p',item.text);line.className=item.fg==='FFE83D'?'concept-yellow':'concept-white';
        if(item.bg==='111111'){
          line.classList.add('example');const marker=item.text.match(/^예(?:시|제)?[:：]?/)[0];
          line.replaceChildren(el('strong',marker),document.createTextNode(item.text.slice(marker.length)));
        }
        preview.append(line);
      }
      c.items=items;
    }catch(e){
      check.checked=false;check.disabled=true;edited.append(el('p','반영 제외 · '+e.message));
    }
  }
  async function addBeamPage(page,number,images){
    const card=el('section'),original=el('div'),edited=el('div'),columns=el('div');
    card.className='concept-card';columns.className='concept-columns';
    original.append(el('strong','원본 캡처'));edited.append(el('strong','빔용 슬라이드 미리보기'));
    columns.append(original,edited);card.append(el('h3',number+'쪽'),columns);body.append(card);
    const c={page,number,selected:{checked:false},items:null};cards.push(c);
    try{
      const texts=[];
      const reviewed=deck.reviewedPages?.[page.objectId];
      if(typeof reviewed==='string'&&reviewed.trim()){
        texts.push(reviewed);
        for(const {image} of images){
          const im=el('img');im.alt=number+'쪽 원본 캡처';im.referrerPolicy='no-referrer';
          im.onerror=()=>im.replaceWith(link('원본 PPT에서 보기',deck.presentationId));
          im.src=image.image.contentUrl;original.append(im);
        }
      }else for(const {image,region} of images){
        const blob=await sourceBlob(image.image,connection,deck,number,region);
        const im=el('img'),local=URL.createObjectURL(blob);
        im.alt=number+'쪽 원본 캡처';im.onload=im.onerror=()=>URL.revokeObjectURL(local);im.src=local;original.append(im);
        const text=await recognize(connection,blob);
        if(!text.trim())throw Error('캡처에서 읽을 수 있는 문자가 없습니다.');
        texts.push(text);
      }
      const pages=beamPages(texts.join('\n'),pageSize(deck),measure);
      for(const [i,items] of pages.entries()){
        if(pages.length>1)edited.append(el('p',(i+1)+' / '+pages.length+'장'));
        const preview=el('div');preview.className='concept-preview';
        for(const item of items){const line=el('p',item.text);line.className=item.fg==='FFE83D'?'concept-yellow':'concept-white';preview.append(line);}
        edited.append(preview);
      }
      c.items=pages;c.selected.checked=true;
    }catch(error){edited.append(el('p','쪽 전체 반영 제외 · '+error.message));}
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
      if(conceptOnly(page)&&candidates.length===elements.filter(e=>e.image).length){
        status.textContent=n+'쪽을 빔용 슬라이드로 변환하고 있습니다…';
        await addBeamPage(page,n,candidates.sort((a,b)=>a.region.y-b.region.y||a.region.x-b.region.x));continue;
      }
      if(!candidates.length)body.append(el('p',n+'쪽 · 단독으로 교체할 수 있는 캡처가 없습니다.'));
      for(const c of candidates){
        status.textContent=n+'쪽 캡처를 빔용 슬라이드로 변환하고 있습니다…';
        await addCard(page,n,c.image,c.region,candidates.length===1);
      }
    }
    const ready=cards.filter(c=>c.items).length;
    status.textContent=deck.title+' · 반영 가능 '+ready+'건';
  });
  };
  apply.onclick=()=>act(async()=>{
    const chosen=cards.filter(c=>c.selected.checked);
    if(!chosen.length||chosen.some(c=>!c.items))throw Error('선택한 캡처를 확인해 주세요.');
    const requests=chosen.slice().reverse().flatMap(c=>c.number?
      beamRequests(c.page,c.number,pageSize(deck),c.items):requestsFor(c.page.objectId,c.image.objectId,c.region,c.items));
    await applyConcept(connection,deck,requests,id=>backup.replaceChildren(link('변환 전 백업 열기',id)));
    finished=true;body.replaceChildren();cards=[];feedback.replaceChildren(el('span',chosen.length+'건을 반영했습니다. '),link('수업용 PPT 열기',deck.presentationId));
  });
  refresh();dialog.showModal();url.focus();
}
