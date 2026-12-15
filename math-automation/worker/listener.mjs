import {readFile,writeFile,mkdir,access,mkdtemp,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn,execFile} from 'node:child_process';
const dir=path.dirname(fileURLToPath(import.meta.url));
const {key,channel,url,anon,evidence}=JSON.parse(await readFile(path.join(dir,'connection.json'),'utf8'));
const python='/Users/kwan/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3';
const log=message=>console.log(new Date().toISOString(),message);
async function rpc(action,id=null,status=null,detail=null){
 const res=await fetch(url+'/rest/v1/rpc/math_review_worker',{method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({p_key:key,p_action:action,p_id:id,p_status:status,p_detail:detail}),signal:AbortSignal.timeout(20000)});
 if(!res.ok)throw Error('Review API '+res.status);
 return res.json();
}
// Keep the dedicated credential in this login session only. Never persist it in a job or environment.
let sessionKey;
async function getSessionKey(){
 if(!sessionKey)sessionKey=new Promise(resolve=>execFile('/usr/bin/security',
  ['find-generic-password','-a','math-review','-s','SocraMathReview-OpenAI','-w'],
  {timeout:15000,maxBuffer:4096},(err,out)=>resolve(err?'':out.trim())));
 const key=await sessionKey;if(!key)sessionKey=null;return key;
}
void getSessionKey();
// The database snapshot is authoritative. Cloud-only audit files must not
// prevent a new review or leave the first job at the head of both queues.
async function processLesson(job,cwd){
 const file=path.join(cwd,'result.json');
 let result;
 await writeFile(path.join(cwd,'submission.json'),JSON.stringify(job),{mode:0o600});
 for(const delay of [0,15000,60000]){
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  const key=await getSessionKey();
  if(!key){
   result={status:'attention',retryable:true,summary:'검수 Mac의 로그인 키체인 접근이 차단됐습니다. Mac 로그인 상태를 확인한 뒤 재검수해 주세요.'};
   continue;
  }
  const code=await new Promise((resolve,reject)=>{
   const proc=spawn(python,[path.join(dir,'homework.py'),'--lesson','--worker-key'],{cwd,stdio:['pipe','inherit','inherit'],timeout:1500000,killSignal:'SIGKILL'});
   proc.stdin.on('error',()=>{});proc.stdin.end(key+'\n');
   proc.on('error',reject);proc.on('close',resolve);
  });
  result=code===0?JSON.parse(await readFile(file,'utf8')):{status:'attention',retryable:true,summary:'검수 프로세스가 종료됐습니다. 재검수해 주세요.'};
  if(/HTTP 401/.test(result.summary))sessionKey=null;
  if(!result.retryable)break;
 }
 result.review_requested_at=job.review_requested_at;
 if(!['passed','attention'].includes(result.status))throw Error('Invalid verdict');
 return result;
}
async function record(job,cwd,result){
 const folder=path.join(evidence,job.id);
 await mkdir(folder,{recursive:true});
 // Atomic replacement avoids opening or truncating a previous offline file.
 const input=await readFile(path.join(cwd,'submission.json'));
 for(const [name,data] of [['submission.json',input],['result.json',JSON.stringify(result)]]){
  const file=path.join(folder,name), tmp=file+'.'+crypto.randomUUID()+'.tmp';
  await writeFile(tmp,data,{mode:0o600,flag:'wx'});
  try{await rename(tmp,file);}
  catch(error){await rm(tmp,{force:true}).catch(()=>{});throw error;}
 }
}
async function run(job){
 if(!/^[a-f\d-]{36}$/.test(job.id))throw Error('Invalid job identifier');
 let cwd,result;
 try{
  cwd=await mkdtemp(path.join(tmpdir(),'socra-review-'));
  result=await processLesson(job,cwd);
 }catch(error){
  log('Review process '+job.id+' '+(error.code||error.name));
  result={status:'attention',summary:'검수 프로그램이 중단됐습니다. 해당 수업을 다시 반영해 주세요.'};
 }
 try{
  if(cwd)await record(job,cwd,result);
 }catch(error){
  log('Review evidence '+job.id+' '+(error.code||error.name));
 }finally{
  if(cwd)await rm(cwd,{recursive:true,force:true}).catch(e=>log('Temp cleanup '+e.code));
 }
 const response=await fetch(url+'/rest/v1/rpc/math_finish_output_review',{
  method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},
  body:JSON.stringify({p_key:key,p_id:job.id,p_status:result.status,p_detail:result.summary,p_fixes:result.approved_crops??{}}),
  signal:AbortSignal.timeout(20000),
 });
 if(!response.ok || await response.json()!==true) throw Error('Could not save review result ('+response.status+')');
 log('Review finished '+job.id+' '+result.status);
}
let homeworkTimer;
async function homeworkRpc(args) {
 const res=await fetch(url+'/rest/v1/rpc/math_homework_text_worker',{method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({p_key:key,...args}),signal:AbortSignal.timeout(20000)});
 if(!res.ok)throw Error('Homework API '+res.status);
 return res.json();
}
async function processHomework(){
 const job=await homeworkRpc({p_action:'next'});
 if(!job.question){
  clearTimeout(homeworkTimer);
  if(job.wait)homeworkTimer=setTimeout(drain,1000*job.wait);
  return false;
 }
 const q=job.question;
 let result={retry:true,detail:'검수 Mac의 전사 서비스 인증을 확인해 주세요.'};
 const modelKey=await getSessionKey();
 if(modelKey){
  result=await new Promise(resolve=>{
   const failed={retry:true,detail:'검수 프로그램에서 숙제 문항 처리를 마치지 못했습니다.'};
   const proc=spawn(python,[path.join(dir,'homework.py'),'--worker-key'],{stdio:['pipe','pipe','inherit'],timeout:95000,killSignal:'SIGKILL'});
   let out='';proc.stdout.on('data',chunk=>out+=chunk);proc.stdin.on('error',()=>{});
   proc.stdin.end(JSON.stringify(q)+'\n'+modelKey+'\n');proc.on('error',()=>resolve(failed));
   proc.on('close',(code,signal)=>{
    if(code===0){try{const parsed=JSON.parse(out);if(parsed?.content||parsed?.detail)return resolve(parsed);}catch{}}
    log('Homework '+q.question_id+' worker exit '+code+' signal '+signal);
    resolve(failed);
   });
  });
 }
 if(result.refresh_key)sessionKey=null;
 const saved=await homeworkRpc({p_action:result.content?'save':'error',p_claim:job.claim,p_id:q.question_id,p_content:result.content??null,p_detail:result.detail??null,p_retry:!!result.retry});
 log('Homework '+q.question_id+' '+(saved ? result.content?'ready':'not ready · '+result.detail : 'selection changed'));
 return true;
}
let busy=false,again=false,retryTimer;
async function drain(){
 again=true;if(busy)return;busy=true;
 try{
  while(again){
   again=false;
   let failed=false;
   try{
    const job=await rpc('next');
    if(job){log('Processing '+job.id);await run(job);again=true;}
   }catch(e){failed=true;log('Lesson queue: '+e.message);}
   try{if(await processHomework())again=true;}
   catch(e){failed=true;log('Homework queue: '+e.message);}
   if(failed)throw Error('Retry pending');
  }
 }catch(e){log('Queue recovery: '+e.message);clearTimeout(retryTimer);retryTimer=setTimeout(drain,30000);}
 finally{busy=false;}
}
let reconnectDelay=1500;
function connect(){
 const ws=new WebSocket(url.replace('https:','wss:')+'/realtime/v1/websocket?apikey='+encodeURIComponent(anon)+'&vsn=1.0.0');
 const topic='realtime:'+channel;
 let ref=1,lastReply=Date.now(),joined=false;
 const send=(t,event,payload)=>ws.send(JSON.stringify({topic:t,event,payload,ref:String(ref++)}));
 const timer=setInterval(()=>{
  if(Date.now()-lastReply>65000){ws.close();return;}
  if(ws.readyState===1)send('phoenix','heartbeat',{});
 },22000);
 ws.onopen=()=>send(topic,'phx_join',{config:{broadcast:{self:false},presence:{enabled:false},postgres_changes:[],private:false}});
 ws.onmessage=event=>{
  let m;try{m=JSON.parse(event.data);}catch{return;}
  if(m.event==='phx_reply'&&m.payload?.status==='ok'){
   lastReply=Date.now();
   if(m.topic===topic&&!joined){joined=true;reconnectDelay=1500;log('Listening for teacher submissions');void drain();}
  }else if(m.topic===topic&&m.event==='broadcast'&&m.payload?.event==='submitted'){log('Submission signal received');void drain();}
  else if(m.event==='phx_error'||m.event==='phx_close'||(m.event==='phx_reply'&&m.payload?.status==='error'))ws.close();
 };
 ws.onerror=()=>ws.close();
 ws.onclose=()=>{clearInterval(timer);setTimeout(connect,reconnectDelay);reconnectDelay=Math.min(30000,reconnectDelay*2);};
}
await access(path.join(dir,'homework.py'));
connect();
