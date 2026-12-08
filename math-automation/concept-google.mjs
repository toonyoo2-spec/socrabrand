const drive='https://www.googleapis.com/drive/v3/files',slides='https://slides.googleapis.com/v1/presentations/';
async function call(url,connection,init={}){
  for(let attempt=0; ; attempt++){
    const response=await fetch(url,{...init,headers:{...connection.headers,...init.headers},cache:'no-store'});
    if(response.ok)return response;

    const error=await response.json().catch(()=>({}));
    const detail=error.error?.message||String(response.status);
    const rateLimited=response.status===429||(response.status===403&&
      error.error?.errors?.some(e=>['rateLimitExceeded','userRateLimitExceeded'].includes(e.reason)));
    if(rateLimited&&attempt<3){
      const delay=Number(response.headers.get('Retry-After'))||[2,8,16][attempt];
      await new Promise(resolve=>setTimeout(resolve,Math.min(delay,60)*1000));
      continue;
    }
    const failure=Error('Google 요청을 처리하지 못했습니다. '+detail);
    failure.reason=error.error?.errors?.[0]?.reason;
    throw failure;
  }
}
const json=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
export async function readDeck(connection,id){
  const file=await (await call(drive+'/'+id+'?supportsAllDrives=true&fields=id,name,mimeType,version,parents,capabilities(canEdit,canCopy)',connection)).json();
  if(file.mimeType!=='application/vnd.google-apps.presentation'||!file.capabilities?.canEdit||!file.capabilities?.canCopy)
    throw Error('편집과 백업 복사가 가능한 Google 슬라이드 링크를 입력해 주세요.');
  const deck=await (await call(slides+id,connection)).json();
  if(!deck.revisionId)throw Error('수정 버전을 확인할 수 없습니다.');
  // Reviewed text is a sibling Drive file, valid only for this exact source revision.
  if(file.parents?.length){
    const query="trashed=false and '"+file.parents[0]+"' in parents and name='"+id+".concept-review.json'";
    const params=new URLSearchParams({q:query,fields:'files(id)',pageSize:'2',supportsAllDrives:'true',includeItemsFromAllDrives:'true'});
    try{
      const {files}=await (await call(drive+'?'+params,connection)).json();
      if(files?.length===1){
        const review=await (await call(drive+'/'+files[0].id+'?alt=media&supportsAllDrives=true',connection)).json();
        if(review.presentationId===id && review.version===file.version){
          const current=await (await call(drive+'/'+id+'?fields=version&supportsAllDrives=true',connection)).json();
          if(current.version===file.version)deck.reviewedPages=review.pages;
        }
      }
    }catch{/* Optional reviewed text. The image conversion path remains available. */}
  }
  return deck;
}
// Signed Slides image URLs sometimes display in an img but prohibit canvas access.
async function exportedImage(connection,deck,number,region){
  const {loadPptx}=await import('./presentation.mjs?concept=2');
  await loadPptx();
  if(!deck.exportZip){
    const type='application/vnd.openxmlformats-officedocument.presentationml.presentation';
    const response=await call(drive+'/'+deck.presentationId+'/export?mimeType='+encodeURIComponent(type),connection);
    deck.exportZip=await window.JSZip.loadAsync(await response.arrayBuffer());
  }
  const zip=deck.exportZip;
  const xml=async path=>new DOMParser().parseFromString(await zip.file(path).async('string'),'application/xml');
  const all=(node,tag)=>Array.from(node.getElementsByTagNameNS('*',tag));
  const slide=await xml('ppt/slides/slide'+number+'.xml');
  const hits=all(slide,'pic').filter(pic=>{
    if(pic.parentElement.localName!=='spTree')return false;
    const transform=all(pic,'xfrm')[0];
    if(!transform)return false;
    const offset=all(transform,'off')[0],extent=all(transform,'ext')[0];
    return [[offset,'x',region.x],[offset,'y',region.y],[extent,'cx',region.w],[extent,'cy',region.h]]
      .every(([node,key,pt])=>node?.hasAttribute(key)&&Math.abs(Number(node.getAttribute(key))/12700-pt)<1);
  });
  if(hits.length!==1)throw Error('PPT에서 원본 캡처를 정확히 식별할 수 없습니다.');
  const rid=all(hits[0],'blip')[0]?.getAttribute('r:embed');
  const rels=await xml('ppt/slides/_rels/slide'+number+'.xml.rels');
  const target=all(rels,'Relationship').find(r=>r.getAttribute('Id')===rid)?.getAttribute('Target');
  if(!target?.startsWith('../media/'))throw Error('캡처 파일을 읽을 수 없습니다.');
  return zip.file('ppt/'+target.slice(3)).async('blob');
}
async function isolatedImage(image,connection){
  const file=await (await call(drive+'?fields=id',connection,json('POST',{
    name:'수학자동화 · 캡처 변환 임시본',mimeType:'application/vnd.google-apps.presentation'
  }))).json();
  try{
    const pageId='capture_page',imageId='capture_image';
    await call(slides+file.id+':batchUpdate',connection,json('POST',{requests:[
      {createSlide:{objectId:pageId,insertionIndex:0,slideLayoutReference:{predefinedLayout:'BLANK'}}},
      {createImage:{objectId:imageId,url:image.contentUrl,elementProperties:{pageObjectId:pageId}}}
    ]}));
    const page=await (await call(slides+file.id+'/pages/'+pageId,connection)).json();
    const element=page.pageElements?.find(e=>e.objectId===imageId);
    const {bounds}=await import('./concept-layout.mjs?v=3');
    const region=element&&bounds(element);
    if(!region)throw Error('원본 캡처의 크기를 읽지 못했습니다.');
    return await exportedImage(connection,{presentationId:file.id},1,region);
  }finally{await call(drive+'/'+file.id,connection,json('PATCH',{trashed:true}));}
}
export async function sourceBlob(image,connection,deck,number,region){
  let bytes;
  const url=URL.canParse(image.contentUrl)?new URL(image.contentUrl):null;
  if(url?.protocol==='https:' && /(?:^|\.)googleusercontent\.com$/.test(url.hostname)){
    try{const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});if(response.ok)bytes=await response.blob();}catch{}
  }
  if(!bytes&&!deck.exportTooLarge){
    try{bytes=await exportedImage(connection,deck,number,region);}
    catch(error){
      if(error.reason!=='exportSizeLimitExceeded'&&!/too large to be exported/i.test(error.message))throw error;
      deck.exportTooLarge=true;
    }
  }
  bytes??=await isolatedImage(image,connection);
  const bitmap=await createImageBitmap(bytes);
  try{
    const crop=image.imageProperties?.cropProperties||{};
    if(crop.angle || Object.values(crop).some(n=>n<0))throw Error('회전하거나 확장한 캡처는 원본을 확인해 주세요.');
    const w=bitmap.width*(1-(crop.leftOffset||0)-(crop.rightOffset||0)),h=bitmap.height*(1-(crop.topOffset||0)-(crop.bottomOffset||0));
    if(w<1||h<1)throw Error('캡처 영역을 확인해 주세요.');
    const factor=Math.min(1,2400/Math.max(w,h));
    const canvas=document.createElement('canvas');canvas.width=Math.round(w*factor);canvas.height=Math.round(h*factor);
    canvas.getContext('2d').drawImage(bitmap,bitmap.width*(crop.leftOffset||0),bitmap.height*(crop.topOffset||0),w,h,0,0,canvas.width,canvas.height);
    return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('이미지를 읽지 못했습니다.')),'image/png'));
  }finally{bitmap.close();}
}
// Drive's Korean OCR creates a temporary document in the active user's Drive.
// Only the ID returned by this exact creation is eligible for cleanup.
export async function recognize(connection,blob){
  const boundary='socra_'+crypto.randomUUID();
  const meta={name:'수학자동화 개념 인식 임시본',mimeType:'application/vnd.google-apps.document'};
  const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: image/png\r\n\r\n',blob,'\r\n--'+boundary+'--']);
  const doc=await (await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=ko&fields=id',connection,{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})).json();
  try{return (await (await call(drive+'/'+doc.id+'/export?mimeType=text%2Fplain',connection)).text()).replace(/^\s*_{8,}\s*(?:\r?\n|$)/,'').trim();}
  finally{await call(drive+'/'+doc.id,connection,json('PATCH',{trashed:true}));}
}
export async function applyConcept(connection,deck,requests,onBackup){
  if(!requests.length)throw Error('반영할 캡처를 선택해 주세요.');
  const now=await (await call(slides+deck.presentationId+'?fields=revisionId',connection)).json();
  if(now.revisionId!==deck.revisionId)throw Error('미리보기 이후 PPT가 수정되었습니다. 다시 불러와 주세요.');
  const backup=await (await call(drive+'/'+deck.presentationId+'/copy?supportsAllDrives=true&fields=id',connection,json('POST',{name:deck.title+' (개념 변환 전 '+new Date().toISOString()+')'}))).json();
  onBackup(backup.id);
  await call(slides+deck.presentationId+':batchUpdate',connection,json('POST',{writeControl:{requiredRevisionId:deck.revisionId},requests}));
}
