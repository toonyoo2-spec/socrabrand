// Drive transport fixture: older files must receive no writes during a regeneration.
import assert from 'node:assert/strict';
import {saveSlidesToStaffDrive} from '../google-drive.mjs';
const originalFetch=globalThis.fetch;
const files=[];
const versions=new Map();
let pending;
try{
 globalThis.fetch=async(url,options)=>{
   const u=new URL(url);
   if(u.pathname==='/drive/v3/files' && !options.method){
     const key=u.searchParams.get('q').match(/value='([a-f0-9]+)'/)[1];
     return Response.json({files:files.filter(f=>f.appProperties.socraMathGeneration===key)});
   }
   if(u.pathname==='/upload/drive/v3/files' && options.method==='POST'){
     pending=JSON.parse(options.body);
     return new Response(null,{headers:{location:'https://www.googleapis.com/upload/drive/session'}});
   }
   if(u.pathname==='/upload/drive/session' && options.method==='PUT'){
     const file={...pending,id:'deck-'+files.length,content:await options.body.text()};files.push(file);return Response.json(file);
   }
   throw Error('Unexpected Drive mutation: '+options.method+' '+u.pathname);
 };
 const save=generation=>saveSlidesToStaffDrive({headers:{}},new Blob(['generated']),'개념탄탄 1강','submission',{id:'folder',canAddChildren:true},async()=>{},generation,async key=>{
   if(!versions.has(key))versions.set(key,versions.size+1);return versions.get(key);
 });
 const first=await save('initial');files[0].content='선생님 수동 교정';
 const second=await save('revision');assert.notEqual(first,second);
 assert.equal(await save('revision'),second);
 assert.deepEqual(files.map(f=>[f.name,f.content]),[['개념탄탄 1강_v1','선생님 수동 교정'],['개념탄탄 1강_v2','generated']]);
}finally{globalThis.fetch=originalFetch;}
