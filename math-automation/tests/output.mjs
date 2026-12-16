import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser=await chromium.launch({channel:'chrome',executablePath:process.env.CHROME_BIN || undefined});
try{
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:8879/math-automation/tests/fixture.html');
 const result=await page.evaluate(async()=>{
   const {mathFragment,linearMath}=await import('../authored-math.mjs');
   const {hasIncompleteMath}=await import('../math-symbols.mjs');
   const {quizPlan}=await import('../quizn-export.mjs');
   const {buildPresentation,quizExcel,bookQuizPreview}=await import('../presentation.mjs');
   // A tiny colored patch used to disable inversion for an entire textbook figure.
   const {addGothicQuestion}=await import('../gothic-question.mjs');
   const fixture=document.createElement('canvas');fixture.width=fixture.height=120;
   const ink=fixture.getContext('2d');ink.fillStyle='white';ink.fillRect(0,0,120,120);
   ink.fillStyle='black';ink.fillRect(10,20,90,4);ink.fillStyle='#ad7900';ink.fillRect(30,60,20,16);
   const blob=await new Promise(resolve=>fixture.toBlob(resolve));
   let figure;
   await addGothicQuestion({addText(){},addImage(image){figure=image;}},{gothic_content:{stem:'도형 [[그림1]]',figures:[[0,0,1,1]],choices:[]}},()=>blob);
   const img=new Image();img.src=figure.data;await img.decode();ink.clearRect(0,0,120,120);ink.drawImage(img,0,0);
   const px=(x,y)=>ink.getImageData(x,y,1,1).data;
   if(px(2,2)[3]!==0 || px(50,21)[0]<245 || px(50,21)[3]<245 || px(35,64)[0]<=px(35,64)[2])throw Error('컬러 도형의 배경·선·강조색 출력 오류');
   const mixed='(10)⁄(2), -3, 0, (15)/(4), 6, -(25)⁄(5), -(17)⁄(6)';
   const quizzes=[
     {slot:1,kind:'short',prompt:'자연수가 아닌 정수는 몇 개인가?\n'+mixed,answer:'3개'},
     {slot:2,kind:'choice',prompt:'옳은 식은?',choices:'((x+1)×2)⁄(3)\n(2^{3})/(4)\n2x3\n2x',answer:'2'},
     {slot:3,kind:'ox',prompt:'자연수 6, 소수 2.5, 2^{3}=8',answer:'O'}
   ];
   const rejects=fn=>{try{fn();return false;}catch{return true;}};
   const xml=async(z,path)=>new DOMParser().parseFromString(await z.file(path).async('string'),'application/xml');
   const {quizAnswer,resolveBookAnswers}=await import('../answer-panel.mjs');
   if (quizAnswer({kind:'short',answer:'-(2)⁄(5)'})!=='-2/5' ||
       quizAnswer({kind:'choice',answer:2,book_quiz:{mode:'single',originalAnswer:[3]}})!=='②' ||
       quizAnswer({kind:'choice',answer:3,book_quiz:{mode:'pairs',originalAnswer:[1,4]}})!=='①, ④\n답 버튼 3')
     throw Error('PPT 보기 기준 정답 변환 오류');
   const unresolved=[{question_id:1},{question_id:1}];
   let confirmations=0;
   await resolveBookAnswers(unresolved,async()=>{confirmations++;return '0';});
   if (confirmations!==1 || unresolved.some(q=>q.projection_answer!=='0')) throw Error('정답 중복 확인 오류');
   const checkPanel=(doc,value)=>{
     const parts=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
     const boxes=parts(doc,'sp').filter(s=>parts(s,'cNvPr')[0]?.getAttribute('name')==='LX_answer_panel');
     if(boxes.length!==1)throw Error('정답칸 누락 또는 중복');
     const box=boxes[0],transform=parts(box,'xfrm')[0];
     const x=Number(parts(transform,'off')[0].getAttribute('x')),w=Number(parts(transform,'ext')[0].getAttribute('cx'));
     if(!(w>0 && x+w<0) || !parts(box,'srgbClr').some(e=>e.getAttribute('val')==='D9EAD3') ||
        parts(box,'t').map(t=>t.textContent).join('')!=='정답:'+value)throw Error('발표 화면 밖 정답칸 검증 실패');
   };
   const hw = {book:'개념원리',label:'23p 7번',slot:1};
   const homeworkDeck = q => buildPresentation({title:'숙제',picks:[],quizzes:[],appendix:[],homework:[q]});
   let missing = '';
   try { await homeworkDeck(hw); } catch (error) { missing = error.message; }
   if (!missing.includes(hw.label) || !missing.includes('전사')) throw Error('숙제 원문 누락 안내 실패');
   const sample={book:'개념원리',section:'이런 문제가 시험에 나온다',label:'80p 9번',slot:1};
   for(const deck of [{picks:[sample]},{appendix:[sample]},{appendix:[{...sample,quiz_override:{book_quiz:{}}}]}]){
     let caught=false;
     try{await buildPresentation({title:'누락',picks:[],quizzes:[],appendix:[],...deck},()=>{throw Error('캡처 대체 금지');});}
     catch(error){caught=error.message.includes(sample.label)&&error.message.includes('전사');}
     if(!caught)throw Error('교재 문항 누락 차단 실패');
   }
   const triangle = {...sample,projection_answer:'12',gothic_content:{stem:'오른쪽 그림에서 삼각형의 한 변에 놓인 네 수의 합이 모두 같을 때',body:'[[그림1]]',figures:[[.25,.29,.8,.8]],choices:[],tables:[]}};
   const lesson=await buildPresentation({title:'수업',picks:[triangle],quizzes:[],appendix:[]},()=>blob);
   const lzip=await window.JSZip.loadAsync(await lesson.arrayBuffer());
   const ls=await xml(lzip,'ppt/slides/slide1.xml');
   if(!ls.documentElement.textContent.includes('삼각형')||ls.getElementsByTagNameNS('*','pic').length!==1)throw Error('지문 텍스트와 도형 분리 실패');
   checkPanel(ls,'12');
   const diagram=ls.getElementsByTagNameNS('*','pic')[0];
   const left=Number(diagram.getElementsByTagNameNS('*','off')[0].getAttribute('x'))/914400;
   const width=Number(diagram.getElementsByTagNameNS('*','xfrm')[0].getElementsByTagNameNS('*','ext')[0].getAttribute('cx'))/914400;
   if(left<8 || width<3 || left+width>15.2)throw Error('지문과 그림 배치 또는 강사 영역 침범 '+left+' '+width);
   const hwBlob = await homeworkDeck({...hw,projection_answer:'②',gothic_content:{stem:'소인수의 합은?',choices:['24','50','84','117','270'],figures:[],tables:[]}});
   const hwZip = await window.JSZip.loadAsync(await hwBlob.arrayBuffer());
   const hwSlide = await xml(hwZip,'ppt/slides/slide1.xml');
   checkPanel(hwSlide,'②');
   let missingAnswer=false;
   try{await homeworkDeck({...hw,gothic_content:{stem:'답 미확인',choices:[]}});}catch(e){missingAnswer=e.message.includes('정답');}
   if(!missingAnswer)throw Error('정답 미확인 문항 처리 오류');
   const hwText = [...hwSlide.getElementsByTagNameNS('*','t')].map(t => t.textContent).join('');
   if (!['소인수의 합은?','24','50','84','117','270'].every(t => hwText.includes(t)) || hwSlide.getElementsByTagNameNS('*','pic').length) throw Error('숙제 지문·보기 텍스트 출력 실패');
   const doc=await buildPresentation({title:'검증',picks:[],quizzes,appendix:[],conceptFive:true});
   const zip=await window.JSZip.loadAsync(await doc.arrayBuffer());
   const slides=[];
   for(let i=1;i<=3;i++){
     const root=await xml(zip,'ppt/slides/slide'+i+'.xml');
     checkPanel(root,['3개','②','O'][i-1]);
     const shapes=[...root.getElementsByTagNameNS('*','sp')];
     const bars=shapes.filter(s=>s.getElementsByTagNameNS('*','prstGeom')[0]?.getAttribute('prst')==='line');
     const txt=[...root.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join('');
     const runs=[...root.getElementsByTagNameNS('*','r')].map(run=>{
       const style=run.getElementsByTagNameNS('*','rPr')[0];
       return {text:run.getElementsByTagNameNS('*','t')[0]?.textContent,
         face:style?.getElementsByTagNameNS('*','latin')[0]?.getAttribute('typeface'),size:Number(style?.getAttribute('sz'))};
     });
     slides.push({bars:bars.length,txt,runs});
   }
   const practice={custom:true,stage_mode:'practice',slot:2,quiz_override:{kind:'choice',choices:'가\n나\n다\n라\n마',prompt:'고르세요.',answer:'5'}};
   const xlsx=await quizExcel(quizzes,[practice],null);
   const workbook=await window.JSZip.loadAsync(await xlsx.arrayBuffer());
   const sheet=await xml(workbook,'xl/worksheets/sheet1.xml'),sst=await xml(workbook,'xl/sharedStrings.xml');
   const cell=ref=>{const c=sheet.querySelector('c[r="'+ref+'"]');return c.getAttribute('t')==='s'?sst.documentElement.children[Number(c.textContent)].textContent:c.textContent;};
   const canvas=await bookQuizPreview({quiz_override:quizzes[0]},()=>{throw Error('unexpected textbook fetch');},true);
   return {slides,preview:mathFragment(mixed).querySelectorAll('[data-rule]').length,
     nested:linearMath('((x+1)×2)⁄(3)'), text:linearMath('https://example.org/a/b'),
     incomplete:['()⁄(2)','(3)/( )','(분자)⁄(2)','x^{}'].every(hasIncompleteMath),
     duplicate:rejects(()=>quizPlan({...quizzes[1],choices:'1\n2\n1\n4'})),
     cells:['C22','D23','F23','G23','H24','I22','I23','I24','B25','H25','I25'].map(cell),
     image:[canvas.width,canvas.height]};
 });
 assert.deepEqual(result.slides.map(s=>s.bars),[4,2,0]);
 const sample=result.slides[2].runs;
 const decimal=sample.find(r=>r.text==='2.5'),integer=sample.find(r=>r.text==='6'),body=sample.find(r=>r.text?.includes('자연수'));
 assert.equal(decimal.face,'Noto Sans KR');assert.equal(integer.face,decimal.face);assert.equal(integer.size,decimal.size);
 assert.ok(integer.size<body.size && integer.size>=3600);
 assert.equal(result.preview,4);
 assert.ok(result.slides.every(s=>!/[⁄]|\)\/\(/.test(s.txt)));
 assert.match(result.slides[1].txt,/2×3/);assert.match(result.slides[1].txt,/2x/);
 assert.equal(result.nested,'((x+1)×2)/3');assert.equal(result.text,'https://example.org/a/b');
 assert.ok(result.incomplete && result.duplicate);
 assert.match(result.cells[0],/10\/2, -3, 0, 15\/4, 6, -25\/5, -17\/6/);
 assert.deepEqual(result.cells.slice(1),['((x+1)×2)/3','2×3','2x','60','3개','2','O','단답형','180','5']);
 assert.ok(result.image.every(n=>n>64));
 console.log('Verified authored math preview, native PPTX geometry, QuizN cells, image output and validation.');
}finally{await browser.close();}
await import('./ppt-versions.mjs');
