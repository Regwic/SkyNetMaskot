import test from 'node:test';
import assert from 'node:assert/strict';
import {createService} from './service.mjs';
import {createStore} from './store.mjs';
import {plans,priceBreakdown} from '../public/domain.mjs';

const credentials=({sessionId,sessionToken,revision})=>({sessionId,sessionToken,revision});
const fields={address:'ул. Профессора Попова, 5',addressConfirmed:true,people:2,calls:false,video:false,games:false,routerModel:'TP-Link TL-WR841N',plan:'promo'};
const send={consent:true,contact:{contactName:'Демо',contact:'demo@example.com'},requestId:'office-check-1234567',visit:{date:'2099-12-15',slot:'evening'}};

test('pricing handles renewals and counts equipment only once',()=>{
 assert.deepEqual(priceBreakdown(plans.promo),{first:325,monthly:700,year:7275,service:7275,equipment:0});
 assert.deepEqual(priceBreakdown(plans.fast,true),{first:4350,monthly:850,year:13700,service:10200,equipment:3500});
 assert.equal(priceBreakdown(null),null);
});

test('updated answers require a fresh selection, preserve a transcript and only expose aggregate figures',async t=>{
 const store=createStore(':memory:');t.after(()=>store.close());
 let modelInput;
 const service=createService({store,env:{},llm:{configured:true,generate:async(_,content)=>{
  modelInput=JSON.parse(content);
  return {summary:'Нужны большие загрузки',recommendation:'Проверить порты',question:'Где поставить роутер?'};
 }}});
 let s=await service.create('home');
 const update=async fields=>{s={...s,...await service.update({...credentials(s),fields})};};
 await update(fields);
 await update({people:5,games:true});
 assert.equal(s.view.next,'plan');assert.equal(s.view.selectedPlan,null);
 await assert.rejects(service.ticket({...credentials(s),...send}),/выберите тариф/);
 await update({plan:'fast',replace:true});
 s={...s,...await service.message({...credentials(s),text:'Сколько стоит тариф?'})};
 const {ticket}=await service.ticket({...credentials(s),...send});
 assert.equal(modelInput.people,5);
 assert.doesNotMatch(JSON.stringify(modelInput),/Попова|example|Демо|Сколько/);
 assert.equal(ticket.summarySource,'yandex_ai_studio');
 assert.equal(ticket.brief.cost.year,13700);
 assert.match(ticket.question,/роутер/);
 assert.match(JSON.stringify(ticket.conversation),/Человек дома: 5/);
 assert.match(ticket.conversation.at(-1).text,/850/);
 const copy=await service.ownTicket({...credentials(s),ticketId:ticket.id});
 assert.deepEqual(copy.ticket.conversation,ticket.conversation);
 const other=await service.create('home');
 await assert.rejects(service.ownTicket({...credentials(other),ticketId:ticket.id}),e=>e.status===404);
 await service.ticket({...credentials(s),...send});
 const overview=await service.publicTickets();
 assert.doesNotMatch(JSON.stringify(overview),/Попова|example|Демо|Сколько|conversation|question|contact|sessionId/);
 assert.deepEqual(overview.analytics,{started:1,sent:1,idle:0,active:0,annual:13700,priced:1,stages:{}});
});

test('the funnel counts a pause once and removes it when the session resumes',async t=>{
 const store=createStore(':memory:');t.after(()=>store.close());
 const service=createService({store,env:{},llm:{configured:false}});
 const s=await service.create('home');
 const session=await store.session(s.sessionId,s.sessionToken);
 session.updatedAt=Date.now()-1900000;session.stage='router';
 await store.updateSession(session);
 const report=async()=>(await service.publicTickets()).analytics;
 assert.deepEqual((await report()).stages,{router:1});
 await service.update({...credentials(s),revision:1,fields:{people:2}});
 assert.equal((await report()).active,1);
 assert.equal((await report()).idle,0);
});

test('a summary outage still leaves an actionable brief for the manager',async t=>{
 const store=createStore(':memory:');t.after(()=>store.close());
 const service=createService({store,env:{VERCEL_ENV:'preview'},llm:{configured:false},logger:{warn(){}},
  fetcher:async()=>new Response(null,{status:503})});
 const s=await service.create('home');
 const result=await service.update({...credentials(s),fields});
 const {ticket}=await service.ticket({...credentials(s),...send,revision:result.revision},'test');
 assert.equal(ticket.summarySource,'template');
 assert.match(ticket.recommendation,/оставить/i);
 assert.ok(ticket.question);
});

test('only an owner in the isolated demo can move their own ticket without an operator login',async t=>{
 const store=createStore(':memory:');t.after(()=>store.close());
 const service=createService({store,env:{VERCEL_ENV:'preview'},llm:{configured:false}});
 const s=await service.create('home');
 const result=await service.update({...credentials(s),fields});
 const {ticket}=await service.ticket({...credentials(s),...send,revision:result.revision});
 const args={...credentials(s),ticketId:ticket.id,status:'in_progress'};
 const other=await service.create('business');
 await assert.rejects(service.demoStatus({...args,...credentials(other)}),e=>e.status===404);
 await assert.rejects(service.demoStatus({...args,status:'unexpected'}),e=>e.status===422);
 assert.equal((await service.demoStatus(args)).ticket.status,'in_progress');
 const production=createService({store,env:{VERCEL:'1',VERCEL_ENV:'production'},llm:{configured:false}});
 await assert.rejects(production.demoStatus(args),e=>e.status===403);
});

test('preview AI takes a per-request token and only gets technical inputs',async t=>{
 const store=createStore(':memory:');t.after(()=>store.close());
 const service=createService({store,env:{VERCEL_ENV:'preview'},llm:{configured:false},fetcher:async(url,options)=>{
   assert.equal(url,'https://ai-gateway.vercel.sh/v1/chat/completions');
   assert.equal(options.headers.Authorization,'Bearer preview-only');
   assert.doesNotMatch(options.body,/Попова|demo@example|Демо|preview-only/);
   const answer={summary:'Домашний интернет',recommendation:'Оставить роутер',question:'Где поставить роутер?'};
   return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
 }});
 const s=await service.create('home');
 const result=await service.update({...credentials(s),fields});
 const {ticket}=await service.ticket({...credentials(s),...send,revision:result.revision},'preview-only');
 assert.equal(ticket.summarySource,'ai_gateway');
 assert.doesNotMatch(JSON.stringify(ticket),/preview-only/);
});

test('the client can inspect the manager brief without submitting, then amend it by editing answers',async t=>{
 const store=createStore(':memory:');t.after(()=>store.close());
 let calls=0;
 const service=createService({store,env:{},llm:{configured:true,generate:async()=>{
   calls++;return {summary:'Вариант '+calls,recommendation:'Уточнить модель',question:'Какая модель?'};
 }}});
 const s=await service.create('home');
 const args=credentials(s);
 await assert.rejects(service.brief(args),e=>e.status===422);
 args.revision=(await service.update({...args,fields})).revision;
 const first=await service.brief(args);
 assert.equal(first.analysis.summary,'Вариант 1');
 assert.equal((await service.publicTickets()).tickets.length,0);
 args.revision=first.revision;
 args.revision=(await service.update({...args,fields:{routerModel:'не знаю'}})).revision;
 const second=await service.brief(args);
 args.revision=second.revision;
 const {ticket}=await service.ticket({...args,...send});
 assert.equal(ticket.summary,'Вариант 2');
 assert.equal(calls,2);
});
