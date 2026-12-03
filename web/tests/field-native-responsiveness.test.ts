import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('native bridge releases stalled reads and connection status, but waits for SQLite write acknowledgement',async()=>{
 const timers=new Map<number,()=>void>(),calls:any[]=[];let sequence=0;
 const window:any={fetch:async()=>{},RJDatabase:{postMessage:(raw:string)=>calls.push(JSON.parse(raw))},dispatchEvent:()=>{}};
 const context=vm.createContext({window,navigator:{geolocation:{}},location:{origin:'https://rjcompressores.app'},setTimeout:(fn:()=>void)=>{timers.set(++sequence,fn);return sequence;},clearTimeout:(id:number)=>timers.delete(id),Blob,Request,Event});
 vm.runInContext(readFileSync('native/runtime.js','utf8').replace('/* INSERT_OFFLINE_CORE */',`handlers.message=event=>event.ports[0].postMessage({ok:true,connected:true});`),context);
 const pending=window.RJOffline.connection();const rejected=assert.rejects(pending,/demorou/);timers.values().next().value!();await rejected;
 const status=window.RJOffline.message('FIELD_STATUS');timers.get(sequence)!();assert.equal((await status).connected,false);
 const write=vm.runInContext('nativeCall("write",{entries:[]})',context);const call=calls.at(-1);assert.equal(call.action,'write');
 let settled=false;write.then(()=>{settled=true;});await Promise.resolve();assert.equal(settled,false);
 window.RJDatabase.onmessage({data:JSON.stringify({id:call.id,value:null})});await write;assert.equal(settled,true);
 const recovered=window.RJOffline.connection();window.RJDatabase.onmessage({data:JSON.stringify({id:calls.at(-1).id,value:true})});assert.equal(await recovered,true);
});

test('stalled online requests and shared work release the UI and queue; caller cancellation is honored',async()=>{
 const handlers:any={},durations:number[]=[];let stall=true;
 const controllerSignal={timeout:(ms:number)=>{durations.push(ms);const c=new AbortController();setTimeout(()=>c.abort(new DOMException('Timed out','TimeoutError')),10);return c.signal;}};
 const context=vm.createContext({Request,Response,URL,FormData,AbortController,AbortSignal:controllerSignal,DOMException,setTimeout,clearTimeout,console,importScripts:()=>{},
  self:{location:{origin:'https://rjcompressores.app'},nativeStorage:{read:async(key:string)=>key==='owner'?'tech':key==='tech:queue'?[]:null,write:async()=>{}},clients:{get:async()=>({url:'https://rjcompressores.app/tecnico'})},addEventListener:(name:string,handler:any)=>handlers[name]=handler},
  fetch:async(_url:any,init:any)=>{if(!stall)return Response.json({ok:true});return new Promise((_resolve,reject)=>{if(init.signal.aborted)reject(init.signal.reason);else init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true});});}});
 vm.runInContext(readFileSync('public/field-offline/sw.js','utf8'),context);
 function fetch(req:Request){let response:any;handlers.fetch({request:req,clientId:'native',respondWith:(value:any)=>response=value,waitUntil:(p:Promise<any>)=>p.catch(()=>{})});return response as Promise<Response>;}
 assert.equal((await fetch(new Request('https://rjcompressores.app/api/field/productivity'))).status,408);
 const shared=await fetch(new Request('https://rjcompressores.app/api/field',{method:'POST',body:JSON.stringify({teamMembers:['other']})}));assert.equal(shared.status,503);
 assert.equal(await vm.runInContext('exclusive(()=>Promise.resolve("released"))',context),'released');
 const c=new AbortController();c.abort();await assert.rejects(fetch(new Request('https://rjcompressores.app/api/field/productivity',{signal:c.signal})),{name:'AbortError'});
 stall=false;assert.equal((await fetch(new Request('https://rjcompressores.app/api/field/productivity'))).status,200);
 assert.ok(durations.includes(15000));assert.ok(durations.includes(90000));
});
