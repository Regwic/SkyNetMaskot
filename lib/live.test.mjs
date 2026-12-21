import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveFlow} from '../public/live.mjs';
import {homeGreeting} from '../public/domain.mjs';
import {createStore} from './store.mjs';
import {createService} from './service.mjs';

test('card and button answers stay in conversation order, survive restore and do not duplicate typed replies',async()=>{
 const originalFetch=globalThis.fetch,originalWindow=globalThis.window;
 const store=createStore(':memory:'),service=createService({store,llm:{configured:false},env:{}});
 try{
  globalThis.window={LUCH_API_BASE:''};
  globalThis.fetch=async(url,options)=>{
   const path=url.split('/api/')[1],data=options.body?JSON.parse(options.body):{};
   const methods={session:'create','session/read':'read','session/update':'update',chat:'message',ticket:'ticket'};
   const result=path==='config'?service.config():await service[methods[path]](path==='session'?data.mode:data);
   return {ok:true,json:async()=>result};
  };
  const node=(tag,text)=>({tag,text,children:[],dataset:{},style:{},append(...items){this.children.push(...items);},
   replaceChildren(){this.children=[];},setAttribute(){},removeAttribute(){},closest(){return null;},getBoundingClientRect(){return {top:200};}});
  const button=(text,click)=>({...node('button',text),click});
  const row=(parent,className)=>{const child=node('div');child.className=className;parent.append(child);return child;};
  const input=(label,value='',type='text')=>{const wrap=node('label',label),field={...node('input'),value,type};wrap.append(field);return [wrap,field];};
  let state={messages:[]},saved;
  const options={current:()=>state,save:()=>{saved=JSON.stringify(state);},say:(text,role='bot')=>state.messages.push([role,text]),node,button,row,input,
   card:(title,...items)=>{const card=node('article',title);card.append(...items);return card;},check:(label,value)=>{const pair=input(label,value,'checkbox');pair[1].checked=value;return pair;},action:run=>run()};
  const flow=await createLiveFlow(options);await flow.ensure('home');
  const walk=el=>[el,...el.children.flatMap(walk)];
  async function choose(label,fieldValue){
   const panel=node('div');flow.renderPanel(panel);const elements=walk(panel);
   if(fieldValue!==undefined)elements.find(el=>el.tag==='input').value=fieldValue;
   const before=state.messages.length;
   await elements.find(el=>el.tag==='button'&&el.text===label).click();
   assert.equal(state.messages.length,before+2);
   assert.equal(state.messages[before][0],'user');assert.equal(state.messages[before+1][0],'bot');
   return state.messages[before][1];
  }
  const addressPanel=node('div');flow.renderPanel(addressPanel);
  const addressInput=walk(addressPanel).find(el=>el.tag==='input');
  const suggestions=walk(addressPanel).find(el=>el.id==='address-suggestions');
  assert.equal(suggestions.hidden,true);
  addressInput.value='мед';addressInput.oninput();
  const beforeAddress=state.messages.length;
  await suggestions.children[0].click();
  assert.equal(state.messages[beforeAddress][1],'Адрес: пр. Медиков, 3');
  assert.equal(state.live.view.next,'people');
  const invalid=node('div');flow.renderPanel(invalid);
  const number=walk(invalid).find(el=>el.tag==='input');
  for(const value of ['0','31','2.1']){
    number.value=value;
    await walk(invalid).find(el=>el.text==='Продолжить').click();
    assert.match(walk(invalid).find(el=>el.className==='address-error').textContent,/от 1 до 30/);
    assert.equal(state.live.view.next,'people');
    assert.equal(number.value,value);
  }
  assert.equal(await choose('Продолжить','4'),'Человек дома: 4');
  assert.equal(await choose('Да'),'Одновременные видеозвонки: Да');
  assert.equal(await choose('Нет'),'Фильмы в 4K: Нет');
  assert.equal(await choose('Да'),'Загрузка больших игр: Да');
  assert.equal(await choose('Продолжить','TP-Link TL-WR841N'),'Роутер: TP-Link TL-WR841N');
  const optionsPanel=node('div');flow.renderPanel(optionsPanel);
  assert.equal(state.live.view.next,'plan');
  assert.equal(walk(optionsPanel).some(el=>el.dataset.application),false);
  assert.equal(await choose('Выбрать Семейный'),'Выбираю тариф «Семейный» · 500 Мбит/с');
  assert.match(await choose('Заменить роутер'),/Добавить роутер Cudy WR3000/);
  const before=state.messages.length;await flow.submit('Спасибо');
  assert.equal(state.messages.length,before+2);assert.deepEqual(state.messages[before],['user','Спасибо']);
  const messages=structuredClone(state.messages);state=JSON.parse(saved);
  const restored=await createLiveFlow(options);await restored.ensure('home');
  assert.deepEqual(state.messages,messages);assert.equal(state.live.fields.people,4);assert.equal(state.live.fields.replace,true);
  const review=node('div');restored.renderPanel(review);
  const application=review.children[0];
  assert.equal(application.dataset.application,'home-review');
  assert.equal(application.children[0].tag,'header');
  assert.ok(walk(application.children[0]).some(el=>el.tag==='h2'&&el.text==='Проверьте заявку'));
  const controls=walk(application);
  const price=controls.find(el=>el.className==='tariff-price');
  assert.deepEqual(price.children.map(el=>el.text),['850','₽/мес.']);
  const send=controls.find(el=>el.tag==='button'&&el.text==='Передать специалисту');
  await send.click();
  assert.match(state.ticketError,/Подтвердите/);
  const fields=controls.filter(el=>el.tag==='input'&&el.type==='text');
  fields.forEach((field,i)=>{field.value=['Тестовый клиент','luch@example.com'][i];field.oninput();});
  controls.find(el=>el.tag==='input'&&el.type==='checkbox').checked=true;
  await send.click();
  assert.match(controls.find(el=>el.id==='visit-error').textContent,/Выберите день визита/);
  const date=controls.find(el=>el.type==='date');
  date.value='2099-12-15';date.oninput();
  const slot=controls.find(el=>el.tag==='select');
  slot.value='evening';slot.onchange();
  await send.click();
  const receipt=node('div');restored.renderPanel(receipt);
  assert.equal(receipt.children[0].dataset.application,'home-done');
  const receiptHeader=walk(receipt.children[0].children[0]);
  assert.ok(receiptHeader.some(el=>el.tag==='h2'&&el.text==='Заявка сохранена'));
  assert.ok(receiptHeader.some(el=>el.text==='В очереди'));
  assert.ok(walk(receipt).some(el=>el.text?.includes('18:00–21:00 (МСК)')));
  assert.ok(walk(receipt).some(el=>el.tag==='strong'&&el.text===state.live.publicId));
 }finally{store.close();globalThis.fetch=originalFetch;globalThis.window=originalWindow;}
});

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
   assert.equal(state.live.fields.address,undefined);assert.deepEqual(state.messages,[['bot',homeGreeting]]);
  }
 }finally{globalThis.fetch=originalFetch;globalThis.window=originalWindow;}
});

test('a configuration outage never silently routes a real request to draft mode',async()=>{
 const originalFetch=globalThis.fetch,originalWindow=globalThis.window;
 try{
  globalThis.window={LUCH_API_BASE:''};
  globalThis.fetch=async()=>{throw new Error('offline');};
  await assert.rejects(createLiveFlow({}),/временно недоступен/);
  globalThis.window.LUCH_STATIC=true;
  assert.equal(await createLiveFlow({}),null);
  globalThis.window.LUCH_STATIC=false;
  globalThis.fetch=async()=>({ok:true,json:async()=>({backend:false})});
  assert.equal(await createLiveFlow({}),null);
 }finally{globalThis.fetch=originalFetch;globalThis.window=originalWindow;}
});
