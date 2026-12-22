import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from './store.mjs';
import {createService} from './service.mjs';
import {createYandexAI} from './llm.mjs';

const offline={configured:false};
function setup(llm=offline,extra={}){
 const store=createStore(':memory:');
 const service=createService({store,llm,...extra});
 return {store,service};
}
function credentials(s){return {sessionId:s.sessionId,sessionToken:s.sessionToken,revision:s.revision};}
const home={address:'пр. Медиков, 3',addressConfirmed:true,people:4,calls:true,video:true,games:true,routerModel:'TP-Link TL-WR841N'};
const contact={contactName:'Тест',contact:'test@example.com'};
const visit={date:'2099-12-15',slot:'evening'};
test('home request validates address, detects bottleneck and persists an idempotent specialist ticket',async()=>{
 const {service,store}=setup();
 let s=await service.create('home');const token=s.sessionToken;
 s={...s,...await service.update({...credentials(s),fields:home})};
 assert.equal(s.view.next,'plan');assert.equal(s.view.ready,false);assert.equal(s.view.selectedPlan,null);
 await assert.rejects(service.ticket({...credentials(s),requestId:'request-00000000001',consent:true,contact}),/Сначала выберите тариф/);
 s={...s,...await service.update({...credentials(s),fields:{plan:'giga'}})};
 assert.equal(s.view.ready,true);assert.equal(s.view.selectedPlan.speed,1000);assert.equal(s.view.equipment.cableCeiling,100);
 const data={...credentials(s),requestId:'request-00000000001',consent:true,contact,visit};
 await assert.rejects(service.ticket({...data,visit:undefined}),/Выберите день визита/);
 await assert.rejects(service.ticket({...data,visit:{...visit,date:'2000-01-01'}}),/более поздний день/);
 await assert.rejects(service.ticket({...data,visit:{...visit,date:'2099-02-29'}}),/действительную дату/);
 const one=await service.ticket(data),two=await service.ticket(data);
 assert.equal(one.ticket.id,two.ticket.id);assert.equal((await service.tickets()).tickets.length,1);
 assert.equal(one.ticket.brief.equipment.cableCeiling,100);
 assert.deepEqual(one.ticket.brief.visit,{date:visit.date,start:'18:00',end:'21:00',timeZone:'Europe/Moscow'});
 assert.equal(one.ticket.delivery.status,'queued');
 await assert.rejects(()=>service.read({sessionId:s.sessionId,sessionToken:'wrong'}));
 assert.equal((await service.read({sessionId:s.sessionId,sessionToken:token})).view.ready,true);
 store.close();
});
test('router lookup verifies exact models and derives the equipment or tariff proposal',async t=>{
 const {service,store}=setup();t.after(()=>store.close());
 let s=await service.create('home');
 const {routerModel,...requirements}=home;
 s={...s,...await service.update({...credentials(s),fields:requirements})};
 const update=async fields=>{s={...s,...await service.update({...credentials(s),fields})};};
 s={...s,...await service.message({...credentials(s),text:'Несуществующий XYZ841'})};
 assert.equal(s.view.routerCheck.own.status,'unverified');
 assert.equal(s.view.routerCheck.recommendation,'check');
 assert.equal(s.view.equipment.cableCeiling,null);
 assert.match(s.reply,/Не нашёл/);
 await update({routerModel:'Keenetic KN-1110'});
 assert.equal(s.view.equipment.cableCeiling,100);
 assert.equal(s.view.routerCheck.recommendation,'replace');
 assert.equal(s.view.routerCheck.slowerPlanId,'basic');
 assert.ok(s.view.offers.some(offer=>offer.id==='basic'));
 assert.match(s.reply,/Cudy WR3000/);
 await update({plan:'basic'});
 assert.equal(s.view.routerCheck.recommendation,'keep');
 assert.ok(s.view.offers.some(offer=>offer.id==='basic'));
 await update({routerModel:'Xiaomi Mi Router 4A',plan:'giga'});
 assert.equal(s.view.routerCheck.own.status,'needs_revision');
 assert.equal(s.view.equipment.cableCeiling,null);
 await update({routerModel:'Archer AX55'});
 assert.equal(s.view.routerCheck.recommendation,'keep');
 assert.equal(s.view.equipment.cableCeiling,1000);
 assert.match(s.view.equipment.source,/tp-link\.com/);
});
test('demo addresses outside the sample list support standard plans, with sample promos still address-specific',async()=>{
 const {service,store}=setup();let s=await service.create('home');
 s={...s,...await service.update({...credentials(s),fields:{...home,plan:'giga'}})};
 s={...s,...await service.update({...credentials(s),fields:{address:'ул. Репищева, 20',addressConfirmed:true,plan:'promo'}})};
 assert.equal(s.view.offers.some(x=>x.id==='promo'),false);assert.equal(s.fields.plan,undefined);assert.equal(s.view.next,'plan');
 const address='ул. Магнитогорская, 8 стр. А';
 s={...s,...await service.update({...credentials(s),fields:{address,addressConfirmed:true,plan:'giga'}})};
 assert.equal(s.view.ready,true);assert.equal(s.view.selectedPlan.speed,1000);assert.equal(s.view.coverage,'available');
 assert.equal(s.view.technicalCheckRequired,false);
 const {ticket}=await service.ticket({...credentials(s),requestId:'request-00000000002',consent:true,contact,visit});
 assert.equal(ticket.brief.address,address);assert.equal(ticket.brief.plan.speed,1000);assert.equal(ticket.brief.educationalData,true);store.close();
});
test('LLM cannot confirm address, select tariff, invent equipment or authorize request',async()=>{
 const llm={configured:true,generate:async()=>({fields:{...home,plan:'giga',replace:true,addressConfirmed:true,companyConfirmed:true},summary:'draft'})};
 const {service,store}=setup(llm);let s=await service.create('home');
 s={...s,...await service.message({...credentials(s),text:'Хочу интернет'})};
 assert.equal(s.view.next,'addressConfirmed');assert.notEqual(s.fields.replace,true);
 await assert.rejects(service.ticket({...credentials(s),requestId:'request-00000000003',consent:true,contact}));
 store.close();
});
test('business legal address stays separate and a confirmed plan yields a specialist brief',async()=>{
 const {service,store}=setup();let s=await service.create('business');
 s={...s,...await service.update({...credentials(s),fields:{inn:'7800000010'}})};
 assert.equal(s.view.business.sector,'Ресторан');
 assert.equal(s.fields.profile,'restaurant');assert.equal(s.fields.address,undefined);
 s={...s,...await service.update({...credentials(s),fields:{companyConfirmed:true,address:'Тестовая, 5',addressConfirmed:true,first:45,second:2,area:120,zones:'два зала, кухня'}})};
 assert.equal(s.view.ready,true);
 const {ticket}=await service.ticket({...credentials(s),requestId:'request-00000000004',consent:true,contact});
 assert.match(ticket.summary,/45/);assert.match(ticket.recommendation,/гостевой/);assert.ok(ticket.brief.openQuestions.length>=1);
 assert.equal(ticket.brief.coverage,'available');store.close();
});
test('business analysis proposes a reviewable sector and keeps its questions in the operator ticket',async t=>{
 const analyses=[];
 const llm={configured:true,async generate(instruction,payload){
   if(!instruction.startsWith('Ты подготавливаешь'))return {};
   const data=JSON.parse(payload);analyses.push(data);
   return {sector:data.description??'Розничная торговля',basis:'Совпали реквизиты торговой сети.',
     recommendation:'Проверить отдельную сеть для касс и складских терминалов.',
     first:{label:'Кассы',question:'Сколько касс подключаем?'},
     second:{label:'Складские терминалы',question:'Сколько терминалов подключаем?'}};
 }};
 const {service,store}=setup(llm,{env:{},fetcher:async url=>{
   if(url.includes('/advanced-search/'))return Response.json({content:[
     {id:1,inn:'2222058686',ogrn:'1062222000000',okved2:'62.01'},
     {id:6185299,inn:'<strong>2222058686</strong>',ogrn:'1062222038812',okved2:'47.19'}
   ]});
   if(url.endsWith('/nbo/organizations/6185299'))return Response.json({
     inn:'2222058686',okved2:{id:'47.19',name:'Розничная торговля в неспециализированных магазинах'}
   });
   assert.ok(url.endsWith('/2222058686'));
   return Response.json({inn:'2222058686',name:{short:'ООО «НОВЭКС»'},ogrn:'1062222038812',region:'Алтайский край'});
 }});
 t.after(()=>store.close());
 let s=await service.create('business');
 const update=async fields=>{s={...s,...await service.update({...credentials(s),fields})};};
 await update({inn:'2222058686',companyConfirmed:true});
 assert.equal(s.view.next,'companyConfirmed');
 assert.equal(s.view.business.sector,'Розничная торговля');
 assert.equal(s.view.business.source,'ai');
 assert.equal(analyses[0].ogrn,'1062222038812');
 assert.equal(analyses[0].okved,'47.19');
 assert.match(analyses[0].activity,/Розничная торговля/);
 assert.equal(s.company.activitySource,'fns_bfo');
 assert.equal(s.fields.first,undefined);
 await update({sector:'Склад розничной сети',companyConfirmed:true});
 assert.equal(s.view.next,'companyConfirmed');
 assert.equal(s.view.business.source,'user');
 await update({companyConfirmed:true,address:'Тестовая, 5',addressConfirmed:true});
 assert.equal(s.view.reply,'Сколько касс подключаем?');
 await update({first:2});
 assert.equal(s.view.reply,'Сколько терминалов подключаем?');
 await update({second:6,area:150,zones:'склад'});
 const {ticket}=await service.ticket({...credentials(s),requestId:'business-analysis-0001',consent:true,contact});
 assert.equal(ticket.brief.company.sector,'Склад розничной сети');
 assert.ok(ticket.brief.requirements.includes('Складские терминалы: 6'));
 assert.equal((await service.tickets()).tickets[0].id,ticket.id);
 assert.equal(analyses.length,2);
});
test('confirmation and contact required; stale revision rejected',async()=>{
 const {service,store}=setup();let s=await service.create('home');
 s={...s,...await service.update({...credentials(s),fields:{...home,plan:'giga'}})};
 await assert.rejects(service.ticket({...credentials(s),requestId:'request-00000000005',consent:false,contact}));
 await assert.rejects(service.ticket({...credentials(s),requestId:'request-00000000005',consent:true,contact:{contactName:'Тест',contact:'++++++++++'}}));
 await assert.rejects(service.update({...credentials(s),revision:0,fields:{people:2}}),error=>error.status===409);
 store.close();
});
test('failed delivery remains retryable without duplicate ticket and carries stable CRM idempotency key',async()=>{
 let attempts=0;
 const {service,store}=setup(offline,{env:{SPECIALIST_WEBHOOK_URL:'https://crm.example/tickets'},fetcher:async(_url,options)=>{
   assert.ok(options.headers['Idempotency-Key']);attempts++;return {ok:attempts>1};
 }});
 let s=await service.create('home');s={...s,...await service.update({...credentials(s),fields:{...home,plan:'giga'}})};
 const {ticket}=await service.ticket({...credentials(s),requestId:'request-00000000006',consent:true,contact,visit});
 assert.equal(ticket.delivery.status,'retry_required');
 const retried=await service.operator({id:ticket.id,retry:true});
 assert.equal(retried.ticket.delivery.status,'delivered');assert.equal((await service.tickets()).tickets.length,1);store.close();
});
test('DeepSeek adapter uses selected models, JSON output and rejects malformed responses',async()=>{
 let calls=[];
 const llm=createYandexAI({YANDEX_API_KEY:'test-secret',YANDEX_FOLDER_ID:'test-folder',YANDEX_VISION_MODEL:'vision-test'},async(url,options)=>{
  calls.push({url,headers:options.headers,body:JSON.parse(options.body)});
  return {ok:true,json:async()=>({choices:[{message:{content:'{"fields":{}}'}}]})};
 });
 await llm.generate('extract','hello');await llm.generate('plan','image',{vision:true});
 assert.equal(calls[0].body.model,'gpt://test-folder/deepseek-v4.1-flash');assert.equal(calls[1].body.model,'gpt://test-folder/vision-test');assert.equal(calls[0].headers['OpenAI-Project'],'test-folder');assert.equal(calls[0].headers.Authorization,'Bearer test-secret');assert.equal(calls[0].body.enable_thinking,undefined);
 assert.equal(calls[0].body.response_format.type,'json_object');
 const broken=createYandexAI({YANDEX_API_KEY:'x',YANDEX_FOLDER_ID:'test-folder'},async()=>({ok:true,json:async()=>({choices:[{message:{content:'not JSON'}}]})}));
 await assert.rejects(broken.generate('x','x'));assert.equal(calls[0].url,'https://ai.api.cloud.yandex.net/v1/chat/completions');
});
test('a company INN typed into the chat populates the name in offline mode',async()=>{
 const {service,store}=setup();let s=await service.create('business');
 assert.equal(s.view.next,'inn');
 s={...s,...await service.message({...credentials(s),text:'7800000010'})};
 assert.equal(s.fields.name,'Ресторан «Маяк»');assert.equal(s.view.next,'companyConfirmed');store.close();
});
test('business lookup validates INN, presents registry facts, and requires confirmation after a correction',async t=>{
 const calls=[];
 const {service,store}=setup(offline,{env:{},fetcher:async url=>{
   calls.push(url);
   if(url.endsWith('/7707083893'))return new Response(null,{status:404});
   if(url.includes('/advanced-search/'))return Response.json({content:[]});
   assert.equal(url,'https://kontragentpro.ru/api/v2/companies/3900019850');
   return Response.json({inn:'3900019850',name:{short:'ООО «Пример»',full:'Общество с ограниченной ответственностью «Пример»'},
     address:{full:'Адрес регистрации, 1'},kpp:'390001001',ogrn:'1233900014699',
     okved:{code:'74.10',name:'Деятельность в области дизайна'},status:'active',registration_date:'2023-06-01'});
 }});
 t.after(()=>store.close());
 let s=await service.create('business');
 const update=async fields=>{s={...s,...await service.update({...credentials(s),fields})};};
 assert.equal(s.view.next,'inn');
 await assert.rejects(update({inn:'3900019851'}),error=>error.code==='INVALID_INN');
 assert.deepEqual(calls,[]);
 await update({inn:'ИНН: 3900 019850',companyConfirmed:true});
 assert.equal(s.view.next,'companyConfirmed');
 assert.equal(s.company.source,'kontragentpro');
 assert.equal(s.company.ogrn,'1233900014699');
 assert.equal(s.company.kpp,'390001001');
 assert.equal(s.company.okved,'74.10');
 assert.equal(s.company.status,'ACTIVE');
 assert.equal(s.company.registered,'Адрес регистрации, 1');
 assert.equal(s.fields.address,undefined);
 assert.equal(s.fields.profile,'studio');
 await update({companyConfirmed:true});
 assert.equal(s.view.next,'address');
 await update({inn:'7707083893'});
 assert.equal(s.view.next,'companyConfirmed');
 assert.equal(s.company.lookupStatus,'not_found');
 assert.equal(s.fields.name,undefined);
 assert.equal(s.fields.profile,undefined);
 await update({name:'Название по данным клиента',profile:'other',companyConfirmed:true});
 assert.equal(s.view.next,'address');
 await update({address:'Фактическая, 3',addressConfirmed:true,first:8});
 assert.equal(s.view.next,'second');
 assert.match(s.view.reply,/гостевым Wi-Fi/);
 assert.equal(calls.length,3);
});
test('ticket submission detects a concurrent change while DeepSeek writes the summary',async()=>{
 let service,session,token;
 const llm={configured:true,generate:async()=>{
   await service.update({sessionId:session.sessionId,sessionToken:token,revision:session.revision,fields:{address:'Новый дом, 1'}});
   return {summary:'Old summary'};
 }};
 const setupResult=setup(llm);service=setupResult.service;session=await service.create('home');token=session.sessionToken;
 session={...session,...await service.update({...credentials(session),fields:{...home,plan:'giga'}})};
 await assert.rejects(service.ticket({...credentials(session),requestId:'request-00000000008',consent:true,contact,visit}),error=>error.status===409);
 assert.equal((await service.tickets()).tickets.length,0);setupResult.store.close();
});

test('recommendation follows multi-turn answers and preserves an explicit client choice',async()=>{
 const {service,store}=setup();let s=await service.create('home');
 s={...s,...await service.update({...credentials(s),fields:{address:home.address,addressConfirmed:true}})};
 assert.equal(s.view.selectedPlan,null);assert.equal(s.view.offers[0].speed,100);
 for(const fields of [{people:4},{calls:true},{video:true},{games:true},{routerModel:'TP-Link TL-WR841N'}])s={...s,...await service.update({...credentials(s),fields})};
 assert.equal(s.view.next,'plan');assert.equal(s.view.offers[0].speed,1000);
 s={...s,...await service.update({...credentials(s),fields:{plan:'fast'}})};
 assert.equal((await service.read(credentials(s))).view.selectedPlan.speed,500);store.close();
});
test('Yandex text credentials do not silently enable vision; full URI is retained',async()=>{
 let body;
 const llm=createYandexAI({YANDEX_API_KEY:'test',YANDEX_FOLDER_ID:'folder',YANDEX_MODEL:'gpt://folder/deepseek-v4.1-flash/latest'},async(_url,options)=>{body=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};});
 assert.equal(llm.configured,true);assert.equal(llm.visionConfigured,false);
 await assert.rejects(llm.generate('plan','image',{vision:true}));
 await llm.generate('extract','text');assert.equal(body.model,'gpt://folder/deepseek-v4.1-flash/latest');
});

test('short colloquial answers advance the current question even if the model returns no fields',async()=>{
 for(const [text,expected] of [['бывает',true],['Иногда!',true],['бывает, но редко',true],['не бывает',false],['никогда',false]]){
  let calls=0;
  const {service,store}=setup({configured:true,generate:async()=>{calls++;return {fields:{}};}});
  let s=await service.create('home');
  s={...s,...await service.update({...credentials(s),fields:{address:home.address,addressConfirmed:true,people:4,calls:true,video:true}})};
  const answer=await service.message({...credentials(s),text});
  assert.equal(answer.fields.games,expected,text);assert.equal(answer.view.next,'routerModel');
  assert.equal(answer.llmUsed,false);assert.equal(calls,0);
  const router=await service.message({...credentials({...s,...answer}),text:'не помню'});
  assert.equal(router.view.next,'plan');assert.equal(router.view.equipment.verified,false);store.close();
 }
});
test('uncertain answers stay unknown and receive a clarification instead of the same question',async()=>{
 const {service,store}=setup({configured:true,generate:async()=>({fields:{}})});
 let s=await service.create('home');
 s={...s,...await service.update({...credentials(s),fields:{address:home.address,addressConfirmed:true,people:4,calls:true,video:true}})};
 const answer=await service.message({...credentials(s),text:'не знаю'});
 assert.equal(answer.fields.games,undefined);assert.equal(answer.view.next,'games');
 assert.notEqual(answer.reply,s.view.reply);assert.match(answer.reply,/хотя бы иногда/);store.close();
});
test('free-form replies still use DeepSeek with the actual question and reach a complete recommendation',async()=>{
 let payload;
 const {service,store}=setup({configured:true,generate:async(_instruction,content)=>{payload=JSON.parse(content);return {fields:{games:true,routerModel:'TP-Link TL-WR841N'}};}});
 let s=await service.create('home');
 s={...s,...await service.update({...credentials(s),fields:{address:home.address,addressConfirmed:true,people:4,calls:true,video:true}})};
 const answer=await service.message({...credentials(s),text:'Пару раз в неделю загружаю игры, роутер TP-Link TL-WR841N'});
 assert.match(payload.nextQuestion,/Скачиваете/);assert.equal(answer.llmUsed,true);
 assert.equal(answer.view.next,'plan');assert.equal(answer.view.equipment.cableCeiling,100);store.close();
});
test('provider diagnostics retain HTTP status without exposing credentials',async()=>{
 const llm=createYandexAI({YANDEX_API_KEY:'must-stay-private',YANDEX_FOLDER_ID:'folder'},async()=>({ok:false,status:401}));
 await assert.rejects(llm.generate('extract','test'),error=>error.providerStatus===401&&error.code==='LLM_HTTP_ERROR'&&!error.message.includes('must-stay-private'));
});

test('questions after the home and business cards get an answer without editing the application',async t=>{
 const prompts=[];
 const llm={configured:true,generate:async(instruction,payload)=>{
   const input=JSON.parse(payload);prompts.push(input);
   if(input.next)return {fields:{},explanation:'Wi‑Fi — беспроводная связь.'};
   if(input.message)return {reply:'Сатурн — планета с кольцами.',fields:{address:'Другой адрес, 17',plan:'basic',replace:true}};
   return {summary:'Подключение по подтверждённым данным.'};
 }};
 const {service,store}=setup(llm,{env:{}});t.after(()=>store.close());
 const created=await service.create('home');
 const initial=await service.message({...credentials(created),text:'Что такое Wi-Fi?'});
 assert.match(initial.reply,/беспроводная связь/);
 assert.equal(initial.view.next,'address');assert.equal(initial.fields.address,undefined);
 let s={...created,...await service.update({...credentials({...created,...initial}),fields:{...home,plan:'giga'}})};
 const answer=await service.message({...credentials(s),text:'Какая планета известна своими кольцами?'});
 assert.match(answer.reply,/Сатурн/);assert.equal(answer.llmUsed,true);
 assert.deepEqual(answer.fields,s.fields);
 assert.equal(prompts.at(-1).card.plan.name,s.view.selectedPlan.name);
 assert.equal(answer.history.at(-1).text,answer.reply);
 s={...s,...answer};
 const {ticket}=await service.ticket({...credentials(s),requestId:'post-card-test-00001',consent:true,contact,visit});
 const appointment=await service.message({...credentials(s),text:'Когда приедет мастер?',ticketId:ticket.id});
 assert.match(appointment.reply,/18:00–21:00 \(МСК\)/);
 assert.match(appointment.reply,/подтвердить визит/);
 s={...s,...appointment};
 await service.operator({id:ticket.id,status:'in_progress'});
 const status=await service.message({...credentials(s),text:'Какой статус моей заявки?',ticketId:ticket.id});
 assert.match(status.reply,/в работе у оператора/);assert.equal(status.llmUsed,false);
 assert.equal((await service.tickets()).tickets.length,1);

 const company=await service.create('business');
 const business={...company,...await service.update({...credentials(company),fields:{
   name:'Тестовая студия',profile:'studio',companyConfirmed:true,address:'Тестовая, 12',addressConfirmed:true,first:4,second:2,area:60,zones:'Два кабинета'
 }})};
 const followup=await service.message({...credentials(business),text:'Где моя заявка?',ticketId:ticket.id});
 assert.equal(prompts.at(-1).card.ticket,null);
 assert.doesNotMatch(followup.reply,new RegExp(ticket.id));
 assert.deepEqual(followup.fields,business.fields);
});

test('the card gives a bounded answer about its own price when the model is unavailable',async t=>{
 const {service,store}=setup();t.after(()=>store.close());
 const created=await service.create('home');
 const s={...created,...await service.update({...credentials(created),fields:{...home,plan:'giga'}})};
 const answer=await service.message({...credentials(s),text:'Сколько стоит тариф?'});
 assert.match(answer.reply,/1100 ₽ в месяц/);assert.doesNotMatch(answer.reply,/демо/);
 assert.equal(answer.llmUsed,false);assert.deepEqual(answer.fields,s.fields);
});

test('business registry outage uses a marked extract only for the matching company, then accepts fresh data',async t=>{
 let down=true;
 const fetcher=async url=>{
   if(down)throw new Error('unavailable');
   return Response.json({inn:'2222058686',ogrn:'1062222038812',name:{short:'Обновлённое название'},okved:'47.19'});
 };
 const {service,store}=setup(offline,{env:{},fetcher});t.after(()=>store.close());
 let s=await service.create('business');
 async function lookup(inn){s={...s,...await service.update({...credentials(s),fields:{inn}})};}
 await lookup('7707083893');
 assert.equal(s.company.manual,true);assert.equal(s.company.extractDate,undefined);
 await lookup('2222058686');
 assert.equal(s.company.extractDate,'2026-12-21');assert.equal(s.company.status,undefined);
 assert.match(s.view.business.sector,/розничная/);assert.equal(s.view.next,'companyConfirmed');
 down=false;await lookup('2222058686');
 assert.equal(s.company.extractDate,undefined);
 assert.equal(s.company.name,'Обновлённое название');
 assert.equal(s.fields.name,s.company.name);
});

test('price and router answers use the selected card without a model round trip',async t=>{
 let calls=0;
 const {service,store}=setup({configured:true,generate:async()=>{calls++;return {};}});
 t.after(()=>store.close());
 let s=await service.create('home');
 s={...s,...await service.update({...credentials(s),fields:{...home,address:'ул. Профессора Попова, 5',plan:'promo'}})};
 for(const [text,expected] of [['Сколько буду платить после акции?',/325.*700/],['Сколько стоит подключение?',/уточнит специалист/],['Подойдёт ли мой роутер?',/100 Мбит/]]){
   s={...s,...await service.message({...credentials(s),text})};
   assert.match(s.reply,expected);
   assert.doesNotMatch(s.reply,/расстояния и помех/);
 }
 assert.equal(calls,0);
});
