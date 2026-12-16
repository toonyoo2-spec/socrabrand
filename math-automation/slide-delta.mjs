// Compare the assembled, editable presentation, including its artwork and speaker notes.
const main = 'ppt/presentation.xml';
const relationshipNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const elements = (doc, name) => Array.from(doc.getElementsByTagNameNS('*', name));
const relPath = path => path.replace(/([^/]+)$/, '_rels/$1.rels');
const resolve = (path, target) => new URL(target, 'https://ppt.invalid/' + path).pathname.slice(1);
const serialize = doc => new XMLSerializer().serializeToString(doc);
async function xml(zip,path) {
  const doc = new DOMParser().parseFromString(await zip.file(path).async('string'),'application/xml');
  if (elements(doc,'parsererror').length) throw Error('PPT 구성 정보를 읽을 수 없습니다.');
  return doc;
}
// Chromium's Rust XML parser sorts namespace declarations. Keep the approved
// Office template order used by existing version hashes. Never change the file.
const templatePrefixes='a r mc mv p c dgm o v pvml com p14 p15 ahyp'.split(' ');
export function fingerprintXML(doc) {
  // This is a disposable parse for hashing only, not the ZIP's source data.
  const root=doc.documentElement;
  const attrs=Array.from(root.attributes);
  const ns=new Map(attrs.filter(a=>a.prefix==='xmlns').map(a=>[a.localName,a]));
  if(ns.size===templatePrefixes.length && templatePrefixes.every(p=>ns.has(p))){
    for(const attr of attrs)root.removeAttributeNode(attr);
    for(const prefix of templatePrefixes)root.setAttributeNodeNS(ns.get(prefix));
    for(const attr of attrs)if(attr.prefix!=='xmlns')root.setAttributeNodeNS(attr);
  }
  return serialize(doc);
}
async function digest(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}

export async function inspectSlides(blob, keys) {
  const zip = await window.JSZip.loadAsync(await blob.arrayBuffer());
  const pres = await xml(zip,main), links = await xml(zip,relPath(main));
  const refs = elements(links,'Relationship');
  const slides = elements(pres,'sldIdLst')[0].children;
  const pages = Array.from(slides, node => {
    const rel = refs.find(r=>r.getAttribute('Id')===node.getAttributeNS(relationshipNS,'id'));
    return {node,rel,path:resolve(main,rel.getAttribute('Target'))};
  });
  const hashes = new Map();
  async function fingerprint(path, ancestors=[]) {
    if (ancestors.includes(path)) return '';
    if (hashes.has(path)) return hashes.get(path);
    const entry=zip.file(path);
    if (!entry) throw Error('PPT 참조 파일이 누락되었습니다. '+path);
    if (!path.endsWith('.xml')) {
      const hash=await digest(await entry.async('uint8array'));
      hashes.set(path,hash);return hash;
    }
    const doc=await xml(zip,path), dependencies=[];
    // Existing decks were backfilled in place. Ignore only the generated
    // off-canvas copy, retaining quiz answers in the original speaker notes.
    if (/^ppt\/slides\/slide\d+\.xml$/.test(path)) {
      for (const sp of elements(doc,'sp')) {
        if (elements(sp,'cNvPr')[0]?.getAttribute('name')==='LX_answer_panel'
            && Number(elements(sp,'off')[0]?.getAttribute('x'))<0) sp.remove();
      }
    }
    // PptxGenJS emits transient identifiers for Office fields. Their values and formatting matter.
    for (const field of elements(doc,'fld')) {
      field.removeAttribute('id');
      if(field.getAttribute('type')==='slidenum') for(const t of elements(field,'t')) t.textContent='';
    }
    if(zip.file(relPath(path))) {
      for(const r of elements(await xml(zip,relPath(path)),'Relationship')) {
        const type=r.getAttribute('Type').split('/').pop();
        if(type==='slide' || (type==='slideLayout' && path.includes('/slideMasters/'))) continue;
        const target=r.getAttribute('Target');
        const value=r.getAttribute('TargetMode')==='External' ? target : await fingerprint(resolve(path,target),[...ancestors,path]);
        dependencies.push([r.getAttribute('Id'),type,value]);
      }
    }
    const hash=await digest(JSON.stringify([fingerprintXML(doc),dependencies]));
    hashes.set(path,hash);return hash;
  }
  if(keys && keys.length!==pages.length) throw Error('슬라이드 순서와 문항 자리가 일치하지 않습니다.');
  const manifest={};
  for(const [index,page] of pages.entries()) {
    page.key=keys?.[index] ?? page.path;
    page.title=elements(await xml(zip,page.path),'t').map(t=>t.textContent).join(' ').trim().slice(0,65) || '이미지 슬라이드';
    if(Object.hasOwn(manifest,page.key)) throw Error('중복된 슬라이드 자리입니다.');
    manifest[page.key]={hash:await fingerprint(page.path),page:index+1};
  }
  return {blob,zip,pres,links,pages,manifest};
}

export function compareSlides(current,prior) {
  const ordered=data=>Object.keys(data).sort((a,b)=>data[a].page-data[b].page);
  const shared=ordered(current).filter(key=>Object.hasOwn(prior,key));
  const oldOrder=ordered(prior).filter(key=>Object.hasOwn(current,key));
  const moved=new Set(shared.filter((key,index)=>oldOrder[index]!==key));
  const changed=ordered(current).filter(key=>current[key].hash!==prior[key]?.hash || moved.has(key));
  const removed=Object.keys(prior).filter(key=>!Object.hasOwn(current,key)).map(key=>prior[key].page).sort((a,b)=>a-b);
  return {changed,removed};
}

export async function extractSlides(deck,changed) {
  if(!changed.length) throw Error('새로 내보낼 슬라이드가 없습니다.');
  if(changed.length===deck.pages.length) return deck.blob;
  const keep=new Set(changed);
  const {zip,pres,links}=deck;
  const skipped=new Set();
  for(const {key,node,rel,path} of deck.pages) {
    if(keep.has(key)) continue;
    node.remove();rel.remove();skipped.add(path);
  }
  zip.file(main,serialize(pres));zip.file(relPath(main),serialize(links));
  // Copy only reachable parts. In particular, exclude omitted slides, notes and private artwork.
  const reachable=new Set(['[Content_Types].xml']);
  async function visit(path) {
    if(reachable.has(path)) return;
    reachable.add(path);
    const rp=path ? relPath(path) : '_rels/.rels';
    if(!zip.file(rp)) return;
    reachable.add(rp);
    const relations=await xml(zip,rp);let edited=false;
    for(const link of elements(relations,'Relationship')) {
      if(link.getAttribute('TargetMode')==='External') continue;
      const target=resolve(path,link.getAttribute('Target'));
      if(skipped.has(target) || link.getAttribute('Type').endsWith('/thumbnail')) {link.remove();edited=true;continue;}
      await visit(target);
    }
    if(edited) zip.file(rp,serialize(relations));
  }
  await visit('');
  if(zip.file('docProps/app.xml')) {
    const app=await xml(zip,'docProps/app.xml');
    for(const n of elements(app,'Slides')) n.textContent=String(changed.length);
    for(const n of [...elements(app,'TitlesOfParts'),...elements(app,'HeadingPairs')]) n.remove();
    zip.file('docProps/app.xml',serialize(app));
  }
  const types=await xml(zip,'[Content_Types].xml');
  for(const part of elements(types,'Override')) if(!reachable.has(part.getAttribute('PartName').slice(1))) part.remove();
  zip.file('[Content_Types].xml',serialize(types));
  for(const [path,entry] of Object.entries(zip.files)) if(!entry.dir && !reachable.has(path)) zip.remove(path);
  return zip.generateAsync({type:'blob',mimeType:deck.blob.type,compression:'DEFLATE'});
}

export function chooseLegacyPages(deck,title,version) {
  const dialog=document.createElement('dialog'), form=document.createElement('form');
  const heading=document.createElement('h3'), hint=document.createElement('p');
  heading.textContent=title+' · _v'+version;
  hint.textContent='기존 PPT에 비교 기록이 없습니다. 이번에 바뀐 쪽을 선택해 주세요. 다음 수정부터는 자동으로 비교합니다.';
  const list=document.createElement('fieldset'), legend=document.createElement('legend');
  legend.textContent='수정본에 포함할 슬라이드';list.append(legend);
  const submit=document.createElement('button');submit.type='submit';submit.textContent='선택한 쪽으로 생성';submit.disabled=true;
  for(const [i,page] of deck.pages.entries()) {
    const label=document.createElement('label'), check=document.createElement('input');
    check.type='checkbox';check.value=String(i+1);
    label.append(check,document.createTextNode((i+1)+'쪽 · '+page.title));list.append(label);
  }
  list.onchange=()=>{submit.disabled=!list.querySelector(':checked');};
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';cancel.onclick=()=>dialog.close();
  dialog.className='slide-migration';form.append(heading,hint,list,cancel,submit);dialog.append(form);document.body.append(dialog);
  return new Promise((resolve,reject)=>{
    form.onsubmit=e=>{e.preventDefault();resolve(Array.from(list.querySelectorAll(':checked'),el=>Number(el.value)));dialog.close();};
    dialog.onclose=()=>{dialog.remove();reject(Error('PPT 생성을 취소했습니다.'));};
    dialog.showModal();
  });
}
