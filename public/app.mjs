import {createLiveFlow} from './live.mjs';
import {api as transportApi} from './transport.mjs';
import {revealMessage} from './message-motion.mjs';
import {addresses,findAddress,plans,routers,recommend,ceiling} from './domain.mjs';
const get=id=>document.getElementById(id);
const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
const start={home:'Где подключаем интернет? Напишите улицу и номер дома.',business:'Напишите ИНН компании, и я помогу собрать бриф на подключение.'};
const fresh=mode=>({step:mode==='home'?'address':'inn',messages:[['bot',start[mode]]]});
let states;
try{states=JSON.parse(localStorage.getItem('luch-v1'));}catch{}
states??={home:fresh('home'),business:fresh('business')};
const textOnly=new URLSearchParams(location.search).get('compare')==='text';
let mode='home',busy=false;
let actionGeneration=0,actionController;
let liveFlow=null;
const current=()=>states[mode];
const save=()=>localStorage.setItem('luch-v1',JSON.stringify(states));
async function api(path,data){
 const generation=actionGeneration;
 const result=await transportApi(path,data,{signal:actionController?.signal});
 if(generation!==actionGeneration)throw new DOMException('Диалог очищен','AbortError');
 return result;
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let pendingReplies=[];
let renderedMode;
let panelSignature='';
function scrollChat(force=false){
 const scroller=document.querySelector('.chat-scroll');
 if(force||scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<150){
   requestAnimationFrame(()=>scroller.scrollTo({top:scroller.scrollHeight,behavior:reducedMotion.matches?'instant':'smooth'}));
 }
}
function renderMessages(animateFrom=Infinity){
 const history=get('history');
 const replies=[];
 if(renderedMode!==mode){history.replaceChildren();renderedMode=mode;}
 const messages=current().messages;
 while(history.children.length>messages.length)history.lastChild.remove();
 messages.forEach(([role,text],index)=>{
   let message=history.children[index];
   if(message?.dataset.role===role&&message.dataset.text===text)return;
   const bubble=node('p',text);
   bubble.className='bubble '+role;
   bubble.dataset.role=role;
   bubble.dataset.text=text;
   if(role==='bot'&&index>=animateFrom&&!reducedMotion.matches){bubble.hidden=true;replies.push([bubble,text]);}
   if(message)message.replaceWith(bubble);else history.append(bubble);
 });
 return replies;
}
function say(text,role='bot'){
 if(busy&&role!=='user'){pendingReplies.push([role,text]);return;}
 current().messages.push([role,text]);
 if(role==='user'){renderMessages();scrollChat(true);}
}
function showActivity(active,label='Готовлю ответ'){
 const chat=document.querySelector('.chat');
 let status=get('thinking-status');
 if(!status){
   status=node('div');status.id='thinking-status';status.className='thinking-status';
   status.setAttribute('role','status');
   const dots=node('span');dots.className='thinking-dots';dots.setAttribute('aria-hidden','true');
   dots.append(node('i'),node('i'),node('i'));
   const text=node('span');text.className='thinking-label';
   status.append(dots,text);
   get('history').after(status);
 }
 status.querySelector('.thinking-label').textContent=label;
 status.hidden=!active;
 chat.setAttribute('aria-busy',String(active));
 document.getElementById('blob')?.classList.toggle('thinking',active);
 const send=get('chat-form').querySelector('button');
 send.classList.toggle('sending',active);
}
function activityLabel(){
 const step=current().step;
 if(step==='address')return 'Проверяю адрес';
 if(step==='inn')return 'Ищу компанию';
 if(step==='router')return 'Сравниваю тариф и роутер';
 if(step.endsWith('form')||step==='business-review'||step==='coverage')return 'Сохраняю выбранные условия';
 return 'Готовлю ответ';
}
function button(text,action,cls){const b=node('button',text);b.type='button';b.className=cls??'';b.onclick=action;return b;}
function card(title,...items){const n=node('article');n.className='card';n.append(node('h3',title),...items);return n;}
function row(parent,cls){const n=node('div');n.className=cls;parent.append(n);return n;}
function input(label,value='',type='text'){const wrap=node('label',label);const field=node('input');field.type=type;field.value=value;wrap.append(field);return [wrap,field];}
function check(label,value){const [wrap,field]=input(label,'','checkbox');wrap.className='check';field.checked=!!value;wrap.prepend(field);return [wrap,field];}

async function action(run,description){
 if(busy)return;
 const generation=++actionGeneration;
 actionController=new AbortController();
 busy=true;
 pendingReplies=[];
 const started=performance.now();
 const label=description??activityLabel();
 render();
 showActivity(true,label);
 scrollChat(true);
 try{await run();}catch(error){if(generation===actionGeneration&&error.name!=='AbortError')say(error.message||'Попробуйте ещё раз.','error');}
 finally{
  if(generation===actionGeneration){
   // Keep fast local updates legible and avoid a flashing activity indicator.
   const remaining=420-(performance.now()-started);
   if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
   if(generation!==actionGeneration)return;
   const animateFrom=current().messages.length;
   current().messages.push(...pendingReplies);
   pendingReplies=[];
   save();
   const signal=actionController.signal;
   const replies=renderMessages(animateFrom);
   if(replies.length)showActivity(true,'Луч печатает');
   for(const [bubble,text] of replies){
    if(generation!==actionGeneration)return;
    await revealMessage(bubble,text,{signal,reducedMotion,onProgress:()=>scrollChat()});
   }
   if(generation!==actionGeneration)return;
   busy=false;actionController=undefined;
   save();
   render();
   scrollChat(true);
  }
 }
}
function address(text){
 const s=current(),house=findAddress(text);
 s.address=house?.name??text;
 if(!house && !/\d/.test(text)){say('Укажите номер дома, чтобы я мог проверить адрес.');return;}
 s.step=house?'needs':'coverage';
 say(house?'Адрес найден. '+(house.plans.includes('promo')?'':'Учебная акция по этому адресу недоступна. ' )+'Сколько вас дома? Бывают параллельные видеозвонки, 4K или загрузки больших игр?':'Этого адреса нет в учебной базе. Могу сохранить запрос на проверку подключения.');
}
function results(){
 const s=current();
 s.offers=recommend(findAddress(s.address),s.needs);
 s.plan=s.offers.includes(s.plan)?s.plan:s.offers[0];
 s.step='compare';
}
function needs(data){
 const s=current();s.needs=data;s.step='router';
 say('Какой у вас роутер? Можно указать модель или год покупки.');
}
function setRouter(id){
 const s=current();s.router=id;s.replace=false;results();
 say(id==='unknown'?'Модель нужно уточнить. Её обычно пишут на наклейке снизу. Пока покажу варианты с отметкой о проверке.':'Сравним, что изменится, если оставить ваш роутер или выбрать замену.');
}
function reset(){
 actionGeneration++;
 actionController?.abort();actionController=undefined;
 liveFlow?.cancel();
 busy=false;pendingReplies=[];
 states[mode]=fresh(mode);renderedMode=undefined;panelSignature='';get('message').value='';
 save();render();scrollChat(true);
 if(liveFlow)return action(()=>liveFlow.ensure(mode),'Начинаю новый диалог');
}
async function draft(data){
 const s=current();s.draft=await api('draft',data);s.step='done';
 say(data.kind==='coverage'?'Запрос на проверку сохранён.':'Черновик заявки сохранён.');
}
async function submit(text){
 if(liveFlow)return liveFlow.submit(text);
 const s=current();say(text,'user');
 if(s.step==='address')return address(text);
 if(s.step==='needs'){
   const people=Number(text.match(/\b\d{1,2}\b/)?.[0])||({один:1,одна:1,двое:2,трое:3,четверо:4}[text.toLowerCase().split(/\s/)[0]])||1;
   const parsed=await api('interpret',{text}).catch(error=>{if(error.name==='AbortError')throw error;return {};});
   return needs({people:Math.min(30,people),calls:/звон|созвон/i.test(text),video:/4k|4к|uhd/i.test(text),games:/скач|тяж[её]л.*игр/i.test(text),...parsed});
 }
 if(s.step==='router')return setRouter(/841/i.test(text)?'old':/wr3000/i.test(text)?'new':'unknown');
 if(s.step==='inn'){
   const inn=text.match(/(?<!\d)\d{10}(?!\d)/)?.[0];
   if(!inn){say('Введите десятизначный ИНН юрлица.');return;}
   const company=await api('company',{inn});
   Object.assign(s,{inn,company,profile:company.profile??'other',step:'business-fields'});
   say(company.manual?'Поиск в реестре сейчас недоступен для этого ИНН. Продолжим по вашим данным.':(company.demo?'Учебная компания. ':'Нашёл компанию. ')+(company.name??'')+' Подтвердите тип площадки и адрес подключения.');
   return;
 }
 say('Воспользуйтесь действиями в карточке ниже.');
}
function renderHome(p,s){
 if(s.step==='address'){
   const r=row(p,'choices');
   for(const a of addresses)r.append(button(a.name,()=>action(()=>{say(a.name,'user');address(a.name); })));
 }
 if(s.step==='coverage'){
   p.append(button('Сохранить запрос',()=>action(()=>draft({kind:'coverage',address:s.address})),'primary'),button('Уточнить адрес',reset));
 }
 if(s.step==='needs'){
   const r=row(p,'fields');
   const [w,n]=input('Человек дома',1,'number');n.min=1;n.max=30;
   const options=['Одновременные видеозвонки','Фильмы в 4K','Скачивание больших игр'].map(t=>check(t,false));
   r.append(w,...options.map(([label])=>label),button('Подобрать тариф',()=>action(()=>needs({people:Math.min(30,Math.max(1,Number(n.value)||1)),calls:options[0][1].checked,video:options[1][1].checked,games:options[2][1].checked}))));
 }
 if(s.step==='router'){
   for(const [id,r] of Object.entries(routers))p.append(button(r.name,()=>action(()=>setRouter(id))));
 }
 if(s.step==='compare'||s.step==='home-form'){
   p.append(node('h3',s.step==='compare'?(textOnly?'Что подойдёт для дома':'Ваш вечер'):'Заявка на подключение'),node('p',s.address));
   const plan=plans[s.plan];
   const available=row(p,'choices');
   for(const id of s.offers){
     const item=plans[id];
     const b=button(item.name+' · '+item.speed+' Мбит/с',()=>{s.plan=id;save();render();});
     b.setAttribute('aria-pressed',String(s.plan===id));available.append(b);
   }
   p.append(node('p',plan.price+' ₽/мес.'+(plan.months?' первые '+plan.months+' мес., затем '+plan.after+' ₽/мес.':'')+' · учебные условия'));
   if(s.step==='compare'&&!textOnly){
     const options=row(p,'choices');
     for(const [key,label] of [['calls','Созвоны'],['video','4K'],['games','Большие игры']]){
       const [w,f]=check(label,s.needs[key]);f.onchange=()=>{s.needs[key]=f.checked;results();s.plan=s.offers[0];save();render();};options.append(w);
     }
   }
   const choices=row(p,textOnly?'fields':'cards');
   for(const replace of [false,true]){
     if(replace&&s.router==='new')continue;
     const r=routers[replace?'new':s.router], speed=ceiling(plan,r), limit=speed!==null&&speed<plan.speed;
     const details=speed===null?'Скорость по кабелю и Wi-Fi требует проверки.':'Кабель до '+speed+' Мбит/с по характеристикам портов. '+(limit?'Роутер ограничивает тариф.':'Порты поддерживают скорость тарифа.');
     const wifi=r.wifi?'Wi-Fi: '+r.wifi+'. '+(r.wan<plan.speed?'Входной порт ограничивает доступ в интернет до '+r.wan+' Мбит/с. ':'')+'Скорость зависит от устройства и условий.':'';
     const chart=node('meter');chart.max=plan.speed;chart.value=speed??0;chart.setAttribute('aria-label','Предел скорости по кабелю');
     const option=card(replace?'Заменить роутер':'Оставить свой роутер',node('p',r.name),node('p',details),node('p',wifi),
       node('p',replace?'+ '+r.price+' ₽ за оборудование':'Без доплаты за оборудование'),
       button(s.replace===replace?'Выбрано':'Выбрать',()=>{s.replace=replace;save();render();},s.replace===replace?'primary':''));
     if(!textOnly&&speed!==null)option.insertBefore(chart,option.children[3]);
     choices.append(option);
   }
   p.append(s.step==='compare'?button('Перейти к оформлению',()=>{s.step='home-form';save();render();},'primary'):
     button('Сохранить черновик',()=>action(()=>draft({kind:'home',address:s.address,plan:s.plan,router:s.replace?'new':s.router,replace:s.replace})),'primary'));
 }
}
const profiles={restaurant:'Ресторан или кафе',studio:'Дизайн-студия',other:'Другая площадка'};
const questions={restaurant:['Гостей в Wi-Fi в час пик','Касс и терминалов'],studio:['Рабочих мест','Одновременных отправок больших файлов'],other:['Рабочих мест','Гостей в Wi-Fi']};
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
   const labels=questions[s.profile];
   const [aWrap,a]=input(labels[0],s.first??'','number');a.min=0;
   const [bWrap,b]=input(labels[1],s.second??'','number');b.min=0;
   const profileLabel=node('label','Тип площадки'),profile=node('select');
   for(const [id,label] of Object.entries(profiles)){const o=node('option',label);o.value=id;profile.append(o);}
   profile.value=s.profile;profileLabel.append(profile);
   function sync(){Object.assign(s,{name:name.value,address:addr.value,area:area.value,zones:zones.value,first:a.value,second:b.value});save();}
   for(const f of [name,addr,area,zones,a,b])f.oninput=sync;
   profile.onchange=()=>{sync();s.profile=profile.value;s.first='';s.second='';save();render();};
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
   r.append(nameWrap,profileLabel,addrWrap,areaWrap,zonesWrap,fileWrap,aWrap,bWrap,button('Открыть бриф',()=>action(()=>{
     sync();if(!s.name?.trim()||!s.address?.trim()||!s.first||!s.second||Number(s.first)<0||Number(s.second)<0)throw new Error('Заполните компанию, адрес и оба поля нагрузки.');
     s.step='business-review';s.peak=true;
   }),'primary'));
 }
 if(s.step==='business-review'){
   p.append(node('h3','Бриф на подключение'),node('p',s.name+' · '+s.address),node('p',[s.area&&s.area+' м²',s.zones].filter(Boolean).join(' · ')));
   const [w,f]=check('Час пик',s.peak);f.onchange=()=>{s.peak=f.checked;save();render();};p.append(w,node('p',businessAdvice(s)),node('small','Доступность и стоимость уточнит SkyNet.'));
   p.append(row(p,'choices'));p.lastChild.append(button('Изменить данные',()=>{s.step='business-fields';save();render();}),
     button('Сохранить бриф',()=>action(()=>draft({kind:'business',name:s.name,inn:s.inn,address:s.address,area:s.area,zones:s.zones,profile:s.profile,needs:businessAdvice(s)+' '+questions[s.profile][0]+': '+s.first+'. '+questions[s.profile][1]+': '+s.second+'.'})),'primary'));
 }
}
function updateIntro(){
 const compact=matchMedia('(max-width:767px)').matches;
 get('intro').textContent=mode==='home'?(compact?'Подберу тариф и проверю ваш роутер.':'Подберём домашний интернет и проверим, какую скорость пропустит ваш роутер.'):(compact?'Подготовлю заявку на интернет для бизнеса.':'Соберём требования к интернету для бизнеса и подготовим заявку.');
}
function render(){
 const s=current(),p=get('panel');
 updateIntro();
 for(const b of document.querySelectorAll('[data-mode]')){b.setAttribute('aria-pressed',String(b.dataset.mode===mode));b.disabled=busy;}
 renderMessages();
 p.replaceChildren();p.className='panel';p.dataset.step=s.step;
 if(!liveFlow&&s.step==='done')p.append(node('h3','Сохранено'),node('p','Номер '+s.draft.id),node('p',s.draft.record.address),
   node('p',[s.draft.record.plan?.name,s.draft.record.router?.name,s.draft.record.name].filter(Boolean).join(' · ')),button('Начать заново',reset));
 else if(liveFlow&&s.live)liveFlow.renderPanel(p);
 else if(mode==='home')renderHome(p,s);else renderBusiness(p,s);
 if((!liveFlow&&s.step==='done')||s.live?.ticket){
   const confirmation=node('span','✓');
   confirmation.className='confirmation-icon';
   confirmation.setAttribute('aria-hidden','true');
   p.prepend(confirmation);
 }
 const form=get('chat-form');form.hidden=!(mode==='home'?['address','needs','router'].includes(s.step):s.step==='inn');
 if(liveFlow)form.hidden=Boolean(s.live?.ticket);
 for(const el of [...form.elements,...p.querySelectorAll('button,input,select')])el.disabled=busy;
 showActivity(busy);
 p.inert=busy;
 p.classList.toggle('panel-busy',busy);
 const signature=mode+'|'+s.step+'|'+p.innerHTML;
 if(!busy&&signature!==panelSignature){
   if(!reducedMotion.matches)p.animate(
     [{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'translateY(0)'}],
     {duration:300,easing:'cubic-bezier(.2,.7,.2,1)'}
   );
   panelSignature=signature;
 }
}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{
 mode=b.dataset.mode;get('message').value='';
 if(liveFlow)return action(()=>liveFlow.ensure(mode),'Восстанавливаю диалог');
 render();scrollChat(true);
};
get('clear-chat').onclick=reset;
get('chat-form').onsubmit=event=>{event.preventDefault();const input=get('message'),text=input.value.trim();if(!text)return;input.value='';action(()=>submit(text));};
render();

async function initializeLive(){
 liveFlow=await createLiveFlow({get,current,save,say,node,button,row,card,input,check,action,render,scrollChat});
 if(liveFlow)await action(()=>liveFlow.ensure(mode),'Открываю диалог');
}
initializeLive().catch(error=>{say(error.message,'error');render();});

// The parent owns the visible viewport; an iframe cannot observe the iOS keyboard.
const expandChat=get('expand-chat');
function setExpanded(expanded){
 document.documentElement.classList.toggle('chat-expanded',expanded);
 expandChat.textContent=expanded?'Вернуться на сайт':'На весь экран';
 expandChat.setAttribute('aria-expanded',String(expanded));
}
function sendViewportAction(data){
 if(window.parent!==window)window.parent.postMessage({type:'luch:viewport',...data},location.origin);
 else if('expanded' in data)setExpanded(data.expanded);
}
expandChat.onclick=()=>sendViewportAction({expanded:expandChat.getAttribute('aria-expanded')!=='true'});
window.addEventListener('message',event=>{
 if(event.source===window.parent&&event.origin===location.origin&&event.data?.type==='luch:expanded'){
  if(typeof event.data.available==='boolean')expandChat.hidden=!event.data.available;
  setExpanded(event.data.expanded===true);
 }
});
document.addEventListener('focusin',event=>{
 if(event.target.matches('input:not([type=checkbox]),select,textarea'))sendViewportAction({editing:true});
});
document.addEventListener('focusout',()=>{
 requestAnimationFrame(()=>sendViewportAction({editing:document.activeElement?.matches('input:not([type=checkbox]),select,textarea')??false}));
});
document.addEventListener('keydown',event=>{if(event.key==='Escape')sendViewportAction({expanded:false});});
function updateStandaloneViewport(){
 if(window.parent===window)document.documentElement.style.setProperty('--chat-viewport-height',(window.visualViewport?.height??innerHeight)+'px');
}
window.visualViewport?.addEventListener('resize',updateStandaloneViewport);
window.addEventListener('resize',updateIntro);
updateStandaloneViewport();
