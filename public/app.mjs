import {applicationCard,createLiveFlow,tariffMetrics,tariffOptions,visitControls} from './live.mjs';
import {api as transportApi} from './transport.mjs';
import {revealMessage} from './message-motion.mjs';
import {appendRouterPhoto} from './router-photo.mjs';
import {lookupRouter,assessRouter} from './router-check.mjs';
import {applicationFollowup,answerFromCard,demoHome,hasHouseNumber,plans,routers,recommend,ceiling,homeGreeting,businessGreeting,businessLoad,parseInn,validInn,formatVisit} from './domain.mjs';
const get=id=>document.getElementById(id);
const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
const start={home:homeGreeting,business:businessGreeting};
const introCopy={
 home:{lead:'Подберу тариф для дома и проверю ваш роутер.',prompt:'Для начала напишите улицу и номер дома.'},
 business:{lead:'Помогу подобрать интернет для вашей компании.',prompt:'Введите ИНН компании из 10 цифр. Я найду реквизиты и покажу их для проверки.'}
};
const introSteps={
 home:[['Адрес подключения',['address','addressConfirmed']],['Задачи и устройства',['needs','people','calls','video','games']],['Роутер и оборудование',[]]],
 business:[['Реквизиты компании',['inn','companyConfirmed']],['Адрес подключения',['address','addressConfirmed']],['Площадка и нагрузка',[]]]
};
const homeNeedsPrompt='Сколько вас дома? Бывают параллельные видеозвонки, 4K или загрузки больших игр?';
const fresh=mode=>({step:mode==='home'?'address':'inn',messages:[['bot',start[mode]]]});
let states;
try{states=JSON.parse(localStorage.getItem('luch-v1'));}catch{}
states??={home:fresh('home'),business:fresh('business')};
for(const message of states.business.messages){
 if(message[0]==='bot')message[1]=message[1].replace(/(Какая площадь помещения в квадратных метрах\?) Можно загрузить планировку\./u,'$1');
}
const firstHomeMessage=states.home.messages[0];
if(firstHomeMessage?.[0]==='bot'&&[
 'Где подключаем интернет? Напишите улицу и номер дома.',
 'Укажите фактический адрес подключения: улицу, дом и при необходимости корпус.'
].includes(firstHomeMessage[1]))firstHomeMessage[1]=homeGreeting;
if(states.home.step==='coverage'){
 const home=states.home;
 home.step='needs';
 if(home.messages.at(-1)?.[0]==='bot')home.messages.at(-1)[1]=homeNeedsPrompt;
}
const textOnly=new URLSearchParams(location.search).get('compare')==='text';
let mode='home',busy=false;
let actionGeneration=0,actionController;
let liveFlow; // undefined while connecting, null only for explicit draft mode
const current=()=>states[mode];
const save=()=>localStorage.setItem('luch-v1',JSON.stringify(states));
async function api(path,data){
 const generation=actionGeneration;
 const result=await transportApi(path,data,{signal:actionController?.signal});
 if(generation!==actionGeneration)throw new DOMException('Диалог очищен','AbortError');
 return result;
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const inputSteps=new Set(['address','addressConfirmed','inn','people','first','second','routerModel']);
let pendingReplies=[];
let replyInApplication=false,activity;
let panelSignature='';
const applicationDiscussion=node('section');
applicationDiscussion.className='application-discussion';
applicationDiscussion.setAttribute('aria-label','Другие вопросы к Арни');
const applicationHistory=node('div');
applicationHistory.className='history';applicationHistory.setAttribute('aria-live','polite');
const followupPrompt=node('p',applicationFollowup);
followupPrompt.className='bubble bot';
applicationDiscussion.append(followupPrompt,applicationHistory);
const currentApplication=()=>get('panel').querySelector('[data-application]');
function applicationTop(scroller,application){
 return scroller.scrollTop+application.getBoundingClientRect().top-scroller.getBoundingClientRect().top-4;
}
function applicationScroll(){
 const application=currentApplication();
 if(!application)return null;
 const scroller=get('panel').parentElement;
 return {key:application.dataset.application,offset:scroller.scrollTop-applicationTop(scroller,application)};
}
function scrollChat(force=false){
 if(currentApplication())return;
 const container=document.querySelector('.chat-scroll');
 const scroller=container.classList.contains('with-docked-input')
   ?container.querySelector('.chat-log'):container;
 if(force||scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<150){
   requestAnimationFrame(()=>{
    if(!currentApplication())scroller.scrollTo({top:scroller.scrollHeight,behavior:reducedMotion.matches?'instant':'smooth'});
   });
 }
}
function messageList(inApplication){return inApplication?(current().applicationMessages??=[]):current().messages;}
function scrollToApplicationMessage(message=applicationHistory.lastElementChild){
 if(!message||message.hidden||!message.isConnected)return;
 const scroller=get('panel').parentElement;
 scroller.scrollTo({top:applicationTop(scroller,message),behavior:'instant'});
}
function welcomeBubble(text){
 const bubble=node('div');
 const plain=node('p',text);
 plain.className='welcome-plain';
 const welcome=get('chat-welcome-template').content.firstElementChild.cloneNode(true);
 welcome.querySelector('.lead').textContent=introCopy[mode].lead;
 welcome.querySelector('.chat-welcome-prompt').textContent=text===start[mode]?introCopy[mode].prompt:text;
 bubble.append(plain,welcome);
 return bubble;
}
function renderMessages(animateFrom=Infinity,inApplication=false){
 const history=inApplication?applicationHistory:get('history');
 const replies=[];
 if(history.dataset.mode!==mode){history.replaceChildren();history.dataset.mode=mode;}
 const messages=messageList(inApplication);
 while(history.children.length>messages.length)history.lastChild.remove();
 messages.forEach(([role,text],index)=>{
   let message=history.children[index];
   if(message?.dataset.role===role&&message.dataset.text===text)return;
   const welcome=!inApplication&&index===0&&role==='bot';
   const bubble=welcome?welcomeBubble(text):node('p',text);
   bubble.className='bubble '+role+(welcome?' welcome-bubble':'');
   bubble.dataset.role=role;
   bubble.dataset.text=text;
   if(!welcome&&role==='bot'&&index>=animateFrom&&!reducedMotion.matches){bubble.hidden=true;replies.push([bubble,text]);}
   if(message)message.replaceWith(bubble);else history.append(bubble);
 });
 return replies;
}
function say(text,role='bot'){
 if(busy&&role!=='user'){pendingReplies.push([role,text]);return;}
 messageList(replyInApplication).push([role,text]);
 if(role==='user'){
   renderMessages(Infinity,replyInApplication);
   if(replyInApplication)scrollToApplicationMessage();else scrollChat(true);
 }
}
function showActivity(active,label='Готовлю ответ'){
 const chat=document.querySelector('.chat');
 if(!activity){
   activity=node('div');activity.id='thinking-status';activity.className='thinking-status';
   activity.setAttribute('role','status');
   const dots=node('span');dots.className='thinking-dots';dots.setAttribute('aria-hidden','true');
   dots.append(node('i'),node('i'),node('i'));
   const text=node('span');text.className='thinking-label';
   activity.append(dots,text);
 }
 const history=replyInApplication?applicationHistory:get('history');
 if(history.nextElementSibling!==activity)history.after(activity);
 activity.querySelector('.thinking-label').textContent=label;
 activity.hidden=!active;
 chat.setAttribute('aria-busy',String(active));
 get('mascot').classList.toggle('thinking',active);
 const send=get('chat-form').querySelector('button');
 send.classList.toggle('sending',active);
}
function activityLabel(){
 const step=liveFlow?(current().live?.view.next??'review'):current().step;
 if(step==='address')return 'Проверяю адрес';
 if(step==='inn')return 'Ищу компанию';
 if(step==='router'||step==='routerModel')return 'Сравниваю тариф и роутер';
 if(step.endsWith('form')||step==='business-review')return 'Сохраняю выбранные условия';
 return 'Готовлю ответ';
}
function button(text,action,cls){const b=node('button',text);b.type='button';b.className=cls??'';b.onclick=action;return b;}
function card(title,...items){const n=node('article');n.className='card';n.append(node('h3',title),...items);return n;}
function row(parent,cls){const n=node('div');n.className=cls;parent.append(n);return n;}
function input(label,value='',type='text'){const wrap=node('label',label);const field=node('input');field.type=type;field.value=value;wrap.append(field);return [wrap,field];}
function check(label,value){const [wrap,field]=input(label,'','checkbox');wrap.className='check';field.checked=!!value;wrap.prepend(field);return [wrap,field];}

async function action(run,description,inApplication=false){
 if(busy)return;
 const previousApplication=applicationScroll();
 const generation=++actionGeneration;
 actionController=new AbortController();
 const signal=actionController.signal;
 busy=true;
 replyInApplication=inApplication;
 pendingReplies=[];
 const started=performance.now();
 const label=description??activityLabel();
 render();
 showActivity(true,label);
 scrollChat(true);
 try{await run(signal);}catch(error){if(generation===actionGeneration&&error.name!=='AbortError')say(error.message||'Попробуйте ещё раз.','error');}
 finally{
  if(generation===actionGeneration){
   // Keep fast local updates legible and avoid a flashing activity indicator.
   const remaining=420-(performance.now()-started);
   if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
   if(generation!==actionGeneration)return;
   const messages=messageList(inApplication),animateFrom=messages.length;
   messages.push(...pendingReplies);
   pendingReplies=[];
   save();
   const replies=renderMessages(animateFrom,inApplication);
   if(replies.length)showActivity(true,'Арни печатает');
   for(const [bubble,text] of replies){
    if(generation!==actionGeneration)return;
    const animation=revealMessage(bubble,text,{signal,reducedMotion,onProgress:()=>{if(!inApplication)scrollChat();}});
    if(inApplication)scrollToApplicationMessage(bubble);
    await animation;
   }
   if(generation!==actionGeneration)return;
   busy=false;actionController=undefined;
   save();
   render(previousApplication);
   if(inApplication)scrollToApplicationMessage();
   replyInApplication=false;
   scrollChat(true);
  }
 }
}
function address(text){
 if(!hasHouseNumber(text)){say('Укажите улицу и номер дома.');return;}
 const s=current(),house=demoHome(text);
 s.address=house.name;
 s.step='needs';
 say(homeNeedsPrompt);
}
function results(){
 const s=current();
 const house=demoHome(s.address);
 s.offers=recommend(house,s.needs);
 const assessment=assessRouter(plans[s.offers[0]],lookupRouter(s.routerModel,s.router),house.plans);
 if(assessment?.slowerPlanId&&!s.offers.includes(assessment.slowerPlanId))s.offers.push(assessment.slowerPlanId);
 delete s.plan;
 s.step='choose-plan';
}
function needs(data){
 const s=current();s.needs=data;s.step='router';
 say('Какая модель роутера? Пришлите фото наклейки с обратной стороны или введите модель. Если не знаете, так и напишите.');
}
function setRouter(model){
 const s=current();s.routerModel=model;s.router=lookupRouter(model).id;s.replace=false;results();
 say(assessRouter(plans[s.offers[0]],lookupRouter(model),demoHome(s.address).plans).message);
 say('Я подобрал для вас подходящие тарифы. Выберите один из них.');
}
function reset(){
 actionGeneration++;
 actionController?.abort();actionController=undefined;
 liveFlow?.cancel();
 busy=false;pendingReplies=[];replyInApplication=false;
 states[mode]=fresh(mode);panelSignature='';get('message').value='';
 save();render();scrollChat(true);
 if(liveFlow!==null)return initializeLive();
}
async function draft(data){
 const s=current();s.draft=await api('draft',data);s.step='done';
 say('Черновик заявки сохранён.');
}
async function submit(text){
 if(liveFlow)return liveFlow.submit(text);
 const s=current();say(text,'user');
 if(replyInApplication){
   const plan=s.draft?.record?.plan??plans[s.plan];
   const router=s.draft?.record?.router??(s.replace?routers.new:lookupRouter(s.routerModel,s.router));
   const equipment=plan?{...router,cableCeiling:ceiling(plan,router)}:null;
   return say(answerFromCard(text,{plan,equipment})||'В учебном режиме могу пояснить условия карточки. Для ответа на другие вопросы нужен сервер чата.');
 }
 if(s.step==='address')return address(text);
 if(s.step==='needs'){
   const people=Number(text.match(/\b\d{1,2}\b/)?.[0])||({один:1,одна:1,двое:2,трое:3,четверо:4}[text.toLowerCase().split(/\s/)[0]])||1;
   const parsed=await api('interpret',{text}).catch(error=>{if(error.name==='AbortError')throw error;return {};});
   return needs({people:Math.min(30,people),calls:/звон|созвон/i.test(text),video:/4k|4к|uhd/i.test(text),games:/скач|тяж[её]л.*игр/i.test(text),...parsed});
 }
 if(s.step==='router')return setRouter(text.slice(0,120));
 if(s.step==='inn'){
   const inn=parseInn(text);
   if(!validInn(inn)){say('Введите действительный ИНН юрлица из 10 цифр.');return;}
   const company=await api('company',{inn});
   Object.assign(s,{inn,company,profile:company.profile??'other',step:'business-fields'});
   say(company.manual?'Поиск в реестре сейчас недоступен для этого ИНН. Продолжим по вашим данным.':(company.demo?'Учебная компания. ':'Нашёл компанию. ')+(company.name??'')+' Проверьте сведения и укажите адрес подключения.');
   return;
 }
 say('Воспользуйтесь действиями в карточке ниже.');
}
function renderHome(p,s){
 if(s.step==='needs'){
   const r=row(p,'fields');
   const [w,n]=input('Человек дома',1,'number');n.min=1;n.max=30;
   const options=['Одновременные видеозвонки','Фильмы в 4K','Скачивание больших игр'].map(t=>check(t,false));
   r.append(w,...options.map(([label])=>label),button('Подобрать тариф',()=>action(()=>needs({people:Math.min(30,Math.max(1,Number(n.value)||1)),calls:options[0][1].checked,video:options[1][1].checked,games:options[2][1].checked}))));
 }
 if(s.step==='router'){
   for(const [id,r] of Object.entries(routers))p.append(button(r.name,()=>action(()=>setRouter(id==='unknown'?'не знаю':r.name))));
   appendRouterPhoto(p,{node,button,action,say,onModel:model=>{
     get('message').value=model;
     say('На наклейке: '+model+'. Проверьте модель и отправьте сообщение.');
   }});
 }
 if(s.step==='choose-plan'){
   tariffOptions(p,s.offers.map(id=>({id,...plans[id]})),lookupRouter(s.routerModel,s.router),{node,row,button,choose:id=>action(()=>{
     s.plan=id;s.step='compare';say('Выбираю тариф «'+plans[id].name+'»','user');
   },'Собираю карточку заявки')});
 }
 if(s.step==='compare'||s.step==='home-form'){
   const application=applicationCard(p,node,{key:s.step,title:s.step==='compare'?'Что подойдёт для дома':'Заявка на подключение',address:s.address});
   p=row(application,'application-section');
   const plan=plans[s.plan];
   const heading=row(p,'application-tariff-heading');
   heading.append(node('h3',plan.name),button('Изменить тариф',()=>{s.step='choose-plan';save();render();scrollChat(true);}));
   tariffMetrics(p,plan,{node,row});
   if(s.step==='compare'&&!textOnly){
     const options=row(p,'choices');
     for(const [key,label] of [['calls','Созвоны'],['video','4K'],['games','Большие игры']]){
       const [w,f]=check(label,s.needs[key]);f.onchange=()=>{s.needs[key]=f.checked;results();save();render();scrollChat(true);};options.append(w);
     }
   }
   const choices=row(p,textOnly?'fields':'cards');
   const assessment=assessRouter(plan,lookupRouter(s.routerModel,s.router),demoHome(s.address).plans);
   for(const replace of [false,true]){
     if(replace&&assessment.recommendation!=='replace'&&!s.replace)continue;
     const r=replace?routers.new:assessment.own, speed=ceiling(plan,r);
     const details=replace?'Порты поддерживают скорость тарифа.':assessment.message;
     const chart=node('meter');chart.max=plan.speed;chart.value=speed??0;chart.setAttribute('aria-label','Предел скорости по кабелю');
     const option=card(r.name,node('p',details),
       node('p',replace?'+ '+r.price+' ₽ за оборудование':'Без доплаты за оборудование'),
       button(s.replace===replace?'Выбрано':replace?'Заменить роутер':'Оставить свой роутер',()=>{s.replace=replace;save();render();},s.replace===replace?'primary':''));
     if(!textOnly&&speed!==null)option.insertBefore(chart,option.lastElementChild);
     if(!replace)option.append(button('Уточнить модель',()=>action(()=>{s.step='router';get('message').value=s.routerModel??'';say('Укажите модель и, если есть, версию с наклейки.');})));
     choices.append(option);
   }
   if(s.step==='compare'){
     p.append(button('Перейти к оформлению',()=>{s.step='home-form';save();render();},'primary'));
   }else{
     const section=row(application,'application-section');
     section.append(node('h3','Когда удобно принять мастера?'));
     const visit=visitControls(section,s.visitDraft??={},{node,row,input,button,save});
     section.append(button('Сохранить черновик',()=>{
       const preferredVisit=visit();
       if(preferredVisit)return action(()=>draft({kind:'home',address:s.address,plan:s.plan,router:s.replace?'new':s.router,routerModel:s.routerModel,replace:s.replace,visit:preferredVisit}));
     },'primary'));
   }
 }
}
function businessAdvice(s){
 if(s.profile==='restaurant')return 'Проверить рабочую сеть для '+s.second+' касс и терминалов и отдельный гостевой Wi-Fi'+(s.peak?' на '+s.first+' одновременных гостей':' для обычной нагрузки')+'.';
 if(s.profile==='studio')return 'Подобрать проводное подключение для '+s.first+' рабочих мест. '+(s.peak&&Number(s.second)>0?'Проверить исходящую скорость для '+s.second+' одновременных отправок больших файлов.':'Уточнить количество одновременных созвонов и требования к исходящей скорости.');
 return 'Подобрать связь для '+s.first+' рабочих мест'+(s.peak?' и '+s.second+' одновременных гостей':'')+'.';
}
function renderBusiness(p,s){
 if(s.step==='inn'){
   const r=row(p,'choices');
   for(const [id,label] of [['7800000002','Демо · студия'],['7800000010','Демо · ресторан']])r.append(button(label,()=>action(()=>submit(id))));
 }
 if(s.step==='business-fields'){
   if(s.company.registered)p.append(node('p','Адрес регистрации · '+s.company.registered));
   const r=row(p,'fields');
   const [nameWrap,name]=input('Компания',s.name??s.company.name);
   const [addrWrap,addr]=input('Фактический адрес',s.address);
   const [areaWrap,area]=input('Площадь, м²',s.area,'number');area.min=0;
   const [zonesWrap,zones]=input('Зоны помещения',s.zones);
   const [fileWrap,file]=input('Планировка, PNG или JPEG','','file');file.accept='image/png,image/jpeg';
   const labels=businessLoad[s.profile];
   const [aWrap,a]=input(labels.first,s.first??'','number');a.min=0;
   const [bWrap,b]=input(labels.second,s.second??'','number');b.min=0;
   const [sectorWrap,sector]=input('Сфера деятельности',s.sector??s.company.activity);
   sector.maxLength=140;
   function sync(){Object.assign(s,{name:name.value,sector:sector.value,address:addr.value,area:area.value,zones:zones.value,first:a.value,second:b.value});save();}
   for(const f of [name,sector,addr,area,zones,a,b])f.oninput=sync;
   file.onchange=()=>{
     const upload=file.files[0];if(!upload)return;
     return action(async()=>{
     if(!['image/png','image/jpeg'].includes(upload.type)||upload.size>5_000_000)throw new Error('Выберите PNG или JPEG размером до 5 МБ.');
     const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(upload);});
     if(s!==current())return;
     const result=await api('plan',{image});
     if(result.manual||(!result.area&&!result.zones?.length)){say('Укажите площадь и зоны вручную.');return;}
     s.area=result.area??s.area;s.zones=result.zones?.join(', ')||s.zones;
     say('Распознал данные плана. Проверьте и исправьте их в карточке.');
     },'Читаю планировку');
   };
   r.append(nameWrap,sectorWrap,addrWrap,areaWrap,zonesWrap,fileWrap,aWrap,bWrap,button('Открыть бриф',()=>action(()=>{
     sync();if(!s.name?.trim()||!s.address?.trim()||!s.first||!s.second||Number(s.first)<0||Number(s.second)<0)throw new Error('Заполните компанию, адрес и оба поля нагрузки.');
     s.step='business-review';s.peak=true;
   }),'primary'));
 }
 if(s.step==='business-review'){
   const application=applicationCard(p,node,{key:s.step,title:'Бриф на подключение',address:s.address});
   p=row(application,'application-section');
   p.append(node('h3',s.name));
   p.append(node('p',[s.sector,s.area&&s.area+' м²',s.zones].filter(Boolean).join(' · ')));
   const [w,f]=check('Час пик',s.peak);f.onchange=()=>{s.peak=f.checked;save();render();};p.append(w,node('p',businessAdvice(s)),node('small','Доступность и стоимость уточнит SkyNet.'));
   p.append(row(p,'choices'));p.lastChild.append(button('Изменить данные',()=>{s.step='business-fields';save();render();}),
     button('Сохранить бриф',()=>action(()=>draft({kind:'business',name:s.name,inn:s.inn,address:s.address,area:s.area,zones:s.zones,profile:s.profile,sector:s.sector,needs:businessAdvice(s)+' '+businessLoad[s.profile].first+': '+s.first+'. '+businessLoad[s.profile].second+': '+s.second+'.'})),'primary'));
 }
}
function updateIntro(s){
 get('intro').textContent=introCopy[mode].lead;
 const steps=introSteps[mode];
 const step=s.live?.view.next??s.step;
 const index=steps.findIndex(([,keys])=>keys.includes(step));
 const active=index===-1?steps.length-1:index;
 const list=get('intro-steps');
 steps.forEach(([label],i)=>{
   const item=list.children[i];
   item.textContent=label;
   if(i===active)item.setAttribute('aria-current','step');
   else item.removeAttribute('aria-current');
 });
}
function render(previousApplication=applicationScroll()){
 const s=current(),p=get('panel');
 updateIntro(s);
 for(const b of document.querySelectorAll('[data-mode]')){b.setAttribute('aria-pressed',String(b.dataset.mode===mode));b.disabled=busy;}
 renderMessages();
 p.replaceChildren();p.className='panel';p.dataset.step=s.step;
 const connecting=liveFlow===undefined||Boolean(liveFlow&&!s.live);
 if(connecting){
   if(!busy)p.append(button('Повторить подключение',initializeLive,'primary'));
 }
 else if(!liveFlow&&s.step==='done'){
   const draft=s.draft;
   const application=applicationCard(p,node,{key:mode+'-draft',title:'Черновик сохранён',address:draft.record.address});
   const details=row(application,'application-section');
   const reference=row(details,'application-reference');
   reference.append(node('span','Номер черновика'),node('strong',draft.id));
   if(draft.record.plan){
     const tariff=row(application,'application-section');
     tariff.append(node('h3',draft.record.plan.name));
     tariffMetrics(tariff,draft.record.plan,{node,row});
   }
   if(draft.record.visit){
     const visit=row(application,'application-section');
     visit.append(node('h3','Удобное время визита'),node('p',formatVisit(draft.record.visit)));
   }
   const name=draft.record.router?.name??draft.record.name;
   if(name){
     const details=row(application,'application-section');
     details.append(node('h3',mode==='home'?'Роутер':'Компания'),node('p',name));
   }
   const footer=row(application,'application-section application-receipt-footer');
   footer.append(button('Начать заново',reset,'primary'));
 }
 else if(liveFlow&&s.live)liveFlow.renderPanel(p);
 else if(mode==='home')renderHome(p,s);else renderBusiness(p,s);
 const application=currentApplication();
 const discussing=application&&!['business-company','edit-answers'].includes(application.dataset.application);
 if(discussing){
   application.after(applicationDiscussion);
   renderMessages(Infinity,true);
 }
 const form=get('chat-form');form.hidden=!(mode==='home'?['address','needs','router'].includes(s.step):s.step==='inn');
 if(liveFlow)form.hidden=Boolean(s.live?.ticket)||['address','addressConfirmed','inn','companyConfirmed'].includes(s.live?.view.next);
 if(discussing)form.hidden=false;
 if(connecting||application?.dataset.application==='edit-answers')form.hidden=true;
 get('clear-chat').disabled=connecting&&busy;
 get('message').placeholder=discussing?'Задайте любой вопрос…':'Напишите сообщение…';
 p.parentElement.classList.toggle('with-docked-input',Boolean(s.live)&&inputSteps.has(p.dataset.step));
 for(const el of [...form.elements,...p.querySelectorAll('button,input,select')])el.disabled=busy;
 showActivity(busy);
 p.inert=busy;
 p.classList.toggle('panel-busy',busy);
 if(application){
   const scroller=p.parentElement;
   const offset=previousApplication?.key===application.dataset.application?Math.max(0,previousApplication.offset):0;
   scroller.scrollTo({top:applicationTop(scroller,application)+offset,behavior:'instant'});
 }
 const signature=mode+'|'+s.step+'|'+p.innerHTML;
 if(!busy&&signature!==panelSignature){
   if(!reducedMotion.matches)p.animate(
     application?[{opacity:0},{opacity:1}]:[{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'translateY(0)'}],
     {duration:300,easing:'cubic-bezier(.2,.7,.2,1)'}
   );
   panelSignature=signature;
 }
}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{
 mode=b.dataset.mode;get('message').value='';
 if(liveFlow!==null)return initializeLive();
 render();scrollChat(true);
};
get('clear-chat').onclick=reset;
get('chat-form').onsubmit=event=>{
 event.preventDefault();const input=get('message'),text=input.value.trim();if(!text||busy)return;
 const inApplication=Boolean(currentApplication());input.value='';
 action(()=>submit(text),inApplication?'Готовлю ответ':undefined,inApplication);
};
function initializeLive(){
 return action(async()=>{
   if(liveFlow===undefined)liveFlow=await createLiveFlow({get,current,save,say,node,button,row,card,input,check,action,render,scrollChat});
   if(liveFlow)await liveFlow.ensure(mode);
 },'Открываю диалог');
}
initializeLive();
