import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser=await chromium.launch({channel:'chrome'});
try {
 const page=await browser.newPage();
 await page.goto((process.env.MATH_TEST_BASE || 'http://127.0.0.1:8879')+'/math-automation/tests/fixture.html');
 const result=await page.evaluate(async()=>{
   const {buildPresentation}=await import('../presentation.mjs');
   const {inspectSlides,compareSlides,extractSlides,fingerprintXML}=await import('../slide-delta.mjs');
   const prefixes='a r mc mv p c dgm o v pvml com p14 p15 ahyp'.split(' ');
   const attrs=items=>items.map(p=>' xmlns:'+p+'="urn:'+p+'"').join('');
   const testXML='<p:sld'+attrs([...prefixes].sort())+' show="1"><p:t>문항</p:t></p:sld>';
   const normalized=fingerprintXML(new DOMParser().parseFromString(testXML,'application/xml'));
   if(normalized!=='<p:sld'+attrs(prefixes)+' show="1"><p:t>문항</p:t></p:sld>')throw Error('PPT template namespace order');
   async function make(prompts,answer='하나'){
     let keys;
     const blob=await buildPresentation({title:'검증',picks:[],appendix:[],quizzes:prompts.map((prompt,i)=>({slot:i+1,kind:'short',prompt,answer:i===1?answer:'하나'})),onPageKeys:k=>{keys=k;}});
     return inspectSlides(blob,keys);
   }
   const one=await make(['첫 질문','두 번째 질문','세 번째 질문']);
   const unpacked=await window.JSZip.loadAsync(await one.blob.arrayBuffer());
   for(const page of one.pages) {
     const doc=new DOMParser().parseFromString(await unpacked.file(page.path).async('string'),'application/xml');
     const panels=[...doc.getElementsByTagNameNS('*','cNvPr')].filter(n=>n.getAttribute('name')==='LX_answer_panel');
     if(panels.length!==1) throw Error('정답칸 결과 확인 실패');
     panels[0].parentNode.parentNode.remove();
     unpacked.file(page.path,new XMLSerializer().serializeToString(doc));
   }
   const legacy=await inspectSlides(await unpacked.generateAsync({type:'blob'}),Object.keys(one.manifest));
   if(compareSlides(one.manifest,legacy.manifest).changed.length)throw Error('기존 정답칸 때문에 수정본 전체 생성');
   const same=await make(['첫 질문','두 번째 질문','세 번째 질문']);
   const two=await make(['첫 질문','수정한 질문','세 번째 질문']);
   const three=await make(['첫 질문','수정한 질문','세 번째 질문'],'둘');
   const four=await make(['첫 질문','수정한 질문'],'둘');
   const diff=(a,b)=>compareSlides(a.manifest,b.manifest);
   const changes=diff(two,one);
   const output=await extractSlides(two,changes.changed);
   const zip=await window.JSZip.loadAsync(await output.arrayBuffer());
   const sliced=await inspectSlides(output);
   return {same:diff(same,one),changes,answer:diff(three,two),removed:diff(four,three),
     count:sliced.pages.length,title:sliced.pages[0].title,files:Object.keys(zip.files).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n))};
 });
 assert.deepEqual(result.same,{changed:[],removed:[]});
 assert.deepEqual(result.changes,{changed:['quiz-1-2'],removed:[]});
 assert.deepEqual(result.answer,result.changes);
 assert.deepEqual(result.removed,{changed:[],removed:[3]});
 assert.equal(result.count,1);assert.match(result.title,/수정한 질문/);assert.deepEqual(result.files,['ppt/slides/slide2.xml']);
 console.log('Verified full deck, unchanged retry, one-slide revision, notes revision, deletion and physical package extraction.');
} finally {await browser.close();}
