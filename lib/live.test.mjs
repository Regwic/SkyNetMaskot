import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveFlow} from '../public/live.mjs';

test('clearing a pending conversation aborts the request and ignores late headers or JSON',async()=>{
 const originalFetch=globalThis.fetch,originalWindow=globalThis.window;
 try{
  for(const phase of ['headers','body']){
   globalThis.window={LUCH_API_BASE:''};
   let state={messages:[]},sessions=0,release,signal,started;
   const waiting=new Promise(resolve=>{started=resolve;});
   const response=data=>({ok:true,json:async()=>data});
   const stale={sessionId:'old-session',revision:9,reply:'Старый ответ',fields:{address:'Старый адрес'},view:{next:'people'}};
   globalThis.fetch=async(url,options)=>{
    if(url.endsWith('/config'))return response({backend:true});
    if(url.endsWith('/session'))return response({sessionId:'session-'+(++sessions),sessionToken:'test-token',revision:0,fields:{},view:{next:'address',reply:'Новый диалог'}});
    assert.ok(url.endsWith('/chat'));signal=options.signal;
    if(phase==='headers')return new Promise(resolve=>{release=()=>resolve(response(stale));started();});
    return {ok:true,json:()=>new Promise(resolve=>{release=()=>resolve(stale);started();})};
   };
   const flow=await createLiveFlow({current:()=>state,save(){},say:(text,role='bot')=>state.messages.push([role,text])});
   await flow.ensure('home');
   const pending=flow.submit('Старый запрос');await waiting;
   flow.cancel();assert.equal(signal.aborted,true);
   state={messages:[]};await flow.ensure('home');
   const stopped=assert.rejects(pending,error=>error.name==='AbortError');release();await stopped;
   assert.equal(state.live.sessionId,'session-2');assert.equal(state.live.revision,0);
   assert.equal(state.live.fields.address,undefined);assert.deepEqual(state.messages,[['bot','Новый диалог']]);
  }
 }finally{globalThis.fetch=originalFetch;globalThis.window=originalWindow;}
});
