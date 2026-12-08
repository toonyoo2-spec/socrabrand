const PPT_RE=/^\/presentation\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/;
export function deckId(input){
  let url;try{url=new URL(input.trim());}catch{}
  const id=url?.pathname.match(PPT_RE)?.[1];
  if(url?.origin!=='https://docs.google.com'||!id)throw Error('Google 슬라이드 편집 링크를 입력해 주세요.');
  return id;
}
export function pageNumbers(input,count){
  const pages=new Set();
  for(const part of input.split(',')){
    const match=part.trim().match(/^(\d+)(?:\s*[-~–]\s*(\d+))?$/);
    if(!match)throw Error('쪽은 1,2 또는 8-15처럼 입력해 주세요.');
    const start=Number(match[1]),end=Number(match[2]??start);
    if(start<1||end<start||end>count)throw Error('1~'+count+'쪽 안에서 범위를 확인해 주세요.');
    for(let i=start;i<=end;i++)pages.add(i);
  }
  return [...pages].sort((a,b)=>a-b);
}
const pt=(n,unit)=>unit==='EMU'?n/12700:n;
export function bounds(el){
  const t=el.transform||{},s=el.size;
  if(!s||t.shearX||t.shearY||t.scaleX<=0||t.scaleY<=0)return null;
  return {x:pt(t.translateX||0,t.unit),y:pt(t.translateY||0,t.unit),
    w:pt(s.width.magnitude,s.width.unit)*(t.scaleX??1),h:pt(s.height.magnitude,s.height.unit)*(t.scaleY??1)};
}
export const pageSize=deck=>({w:pt(deck.pageSize.width.magnitude,deck.pageSize.width.unit),h:pt(deck.pageSize.height.magnitude,deck.pageSize.height.unit)});
const color=hex=>({rgbColor:{red:parseInt(hex.slice(0,2),16)/255,green:parseInt(hex.slice(2,4),16)/255,blue:parseInt(hex.slice(4,6),16)/255}});
export function planConcept(text,region,size,measure){
  const left=Math.max(0,region.x),top=Math.max(0,region.y);
  const width=Math.min(region.x+region.w,size.w*.765)-left;
  const bottom=Math.min(region.y+region.h,size.h*.91);
  const lines=text.trim().split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length)throw Error('변환할 내용을 확인해 주세요.');
  const items=[];let y=top;
  for(const [i,line] of lines.entries()){
    const example=/^(?:예(?:시|제)?)(?:\s|[:：])/.test(line);
    const title=i===0 && !example;
    const font=title?22:18;
    const inner=(width-24)/1.13;
    const wrapped=[];let row='';
    for(const word of line.split(/\s+/)){
      if(measure(word,font)>inner)throw Error('긴 수식이나 단어를 검토해 주세요. 원본 영역에 들어가지 않습니다.');
      const next=row?row+' '+word:word;
      if(row && measure(next,font)>inner){wrapped.push(row);row=word;}else row=next;
    }
    wrapped.push(row);
    const h=Math.ceil(wrapped.length*font*1.38+10);
    if(y+h>bottom)throw Error('18pt와 강사 공간을 확보하기 어렵습니다. 문단을 정리하거나 이 쪽을 제외해 주세요.');
    items.push({x:left,y,w:Math.min(width,Math.max(...wrapped.map(s=>measure(s,font)))*1.13+24),h,font,
      fg:title||example?'FFE83D':'FFFFFF',bg:example?'111111':'203D32',text:wrapped.join('\n')});
    y+=h+4;
  }
  return items;
}
export function requestsFor(pageId,imageId,region,items){
  const out=[];
  const shape=(r,bg)=>{
    const id='concept_'+crypto.randomUUID().replaceAll('-','');
    out.push({createShape:{objectId:id,shapeType:'RECTANGLE',elementProperties:{pageObjectId:pageId,
      size:{width:{magnitude:r.w,unit:'PT'},height:{magnitude:r.h,unit:'PT'}},
      transform:{scaleX:1,scaleY:1,translateX:r.x,translateY:r.y,unit:'PT'}}}},
    {updateShapeProperties:{objectId:id,shapeProperties:{shapeBackgroundFill:{solidFill:{color:color(bg)}},outline:{propertyState:'NOT_RENDERED'},contentAlignment:'MIDDLE'},fields:'shapeBackgroundFill,outline,contentAlignment'}});
    return id;
  };
  if(imageId)out.push({deleteObject:{objectId:imageId}});
  shape(region,'111111');
  for(const r of items){
    const id=shape(r,r.bg);out.push({insertText:{objectId:id,text:r.text,insertionIndex:0}},
    {updateTextStyle:{objectId:id,textRange:{type:'ALL'},style:{fontFamily:'Noto Sans KR',fontSize:{magnitude:r.font,unit:'PT'},bold:true,foregroundColor:{opaqueColor:color(r.fg)}},fields:'fontFamily,fontSize,bold,foregroundColor'}},
    {updateParagraphStyle:{objectId:id,textRange:{type:'ALL'},style:{alignment:'START',lineSpacing:100,spaceAbove:{magnitude:0,unit:'PT'},spaceBelow:{magnitude:0,unit:'PT'}},fields:'alignment,lineSpacing,spaceAbove,spaceBelow'}});
    if(r.bg==='111111'){
      const label=r.text.match(/^예(?:시|제)?[:：]?/);
      if(label && label[0].length<r.text.length)out.push({updateTextStyle:{objectId:id,
        textRange:{type:'FIXED_RANGE',startIndex:label[0].length,endIndex:r.text.length},
        style:{foregroundColor:{opaqueColor:color('FFFFFF')}},fields:'foregroundColor'}});
    }
  }
  return out;
}

export function conceptOnly(page){
  return page.pageElements?.some(e=>e.image) && page.pageElements.every(e=>e.image ||
    (e.shape?.text?.textElements||[]).map(t=>t.textRun?.content||'').join('').trim()==='개념 부분');
}

export function beamPages(text,size,measure){
  const pad=size.w*.025,region={x:pad,y:size.h*.045,w:size.w*.735,h:size.h*.86};
  const pages=[];let lines=[];
  const layout=parts=>planConcept(parts.join('\n'),region,size,measure);
  for(const line of text.trim().split(/\n+/).map(s=>s.trim()).filter(Boolean)){
    try{layout([...lines,line]);}
    catch(error){
      if(!lines.length)throw error;
      pages.push(layout(lines));lines=[];
    }
    lines.push(line);
  }
  pages.push(layout(lines));
  return pages;
}

export function beamRequests(page,number,size,pages){
  const full={x:0,y:0,w:size.w,h:size.h};
  const requests=page.pageElements.map(e=>({deleteObject:{objectId:e.objectId}}));
  for(const [i,items] of pages.entries()){
    const pageId=i?'concept_slide_'+crypto.randomUUID().replaceAll('-',''):page.objectId;
    if(i)requests.push({createSlide:{objectId:pageId,insertionIndex:number-1+i,slideLayoutReference:{predefinedLayout:'BLANK'}}});
    requests.push(...requestsFor(pageId,null,full,items));
  }
  return requests;
}
