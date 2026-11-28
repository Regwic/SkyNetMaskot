import {formatVisit,ticketRefreshKey} from './domain.mjs';

const base=(window.LUCH_API_BASE||'').replace(/\/$/,'');
const get=id=>document.getElementById(id);
const login=get('login'),tokenInput=get('token'),controls=get('controls'),status=get('status'),tickets=get('tickets');
const operatorMode=new URLSearchParams(location.search).get('operator')==='1';
const states={new:'Новая',in_progress:'В работе',completed:'Завершена'};
const queueTitle='Все заявки · Арни';
const refreshInterval=5_000;
const dateFormat=new Intl.DateTimeFormat('ru',{dateStyle:'short',timeStyle:'short'});
const dayFormat=new Intl.DateTimeFormat('ru',{dateStyle:'short',timeZone:'UTC'});
let session;

function element(tag,text,className){
 const node=document.createElement(tag);
 if(text!==undefined)node.textContent=text;
 if(className)node.className=className;
 return node;
}

function announce(message,error=false){
 status.toggleAttribute('data-error',error);
 if(status.textContent!==message)status.textContent=message;
}

async function request(active,path,data){
 const url=active.key?'/api/operator/'+path:'/api/requests';
 const response=await fetch(base+url,{
  method:data?'POST':'GET',
  cache:'no-store',
  headers:{...(active.key?{Authorization:'Bearer '+active.key}:{}),...(data?{'Content-Type':'application/json'}:{})},
  body:data?JSON.stringify(data):undefined,
  signal:AbortSignal.any([active.controller.signal,AbortSignal.timeout(15_000)])
 });
 const result=await response.json();
 if(!response.ok)throw Object.assign(new Error(result.error||'Сервис временно недоступен.'),{status:response.status});
 return result;
}

function signOut(message='',error=false){
 if(session){
  clearTimeout(session.timer);
  session.controller.abort();
  session=undefined;
 }
 login.hidden=false;controls.hidden=true;tickets.replaceChildren();
 document.title=queueTitle;
 announce(message,error);
 tokenInput.focus();
}

function ticketCard(active,ticket,externalDelivery){
 const {brief,contact}=ticket;
 const article=element('article',undefined,'ticket');
 article.dataset.status=ticket.status;
 const head=element('div',undefined,'ticket-head');
 head.append(element('h2',active.key?brief.subject:ticket.subject),element('span',states[ticket.status],'badge'));
 const datetime=active.key?ticket.createdAt:ticket.date;
 const created=new Date(datetime);
 const formatter=active.key?dateFormat:dayFormat;
 const timestamp=element('time',Number.isNaN(created.getTime())?'':formatter.format(created));
 timestamp.dateTime=datetime;
 const meta=element('small');meta.append(timestamp,' · ',ticket.id);
 article.append(head,meta);
 if(!active.key)return article;
 const facts=element('dl');
 function fact(label,value){
  if(value===null||value===undefined||value==='')return;
  const item=element('div'),description=element('dd');
  description.append(value);item.append(element('dt',label),description);facts.append(item);
 }
 fact('Адрес',brief.address);
 fact('Клиент',contact.name);
 const link=element('a',contact.value);
 link.href=contact.value.includes('@')
  ? 'mailto:'+encodeURIComponent(contact.value).replace('%40','@')
  : 'tel:'+contact.value.replace(/[^+\d]/g,'');
 fact('Связаться',link);
 fact('Компания',brief.company?.name);
 fact('Сфера деятельности',brief.company?.sector);
 if(brief.plan)fact('Тариф',brief.plan.name+' · '+brief.plan.speed+' Мбит/с');
 if(brief.visit)fact('Удобное время визита',formatVisit(brief.visit));
 fact('Роутер',brief.equipment?.name);
 const details=element('details');
 details.append(element('summary','Детали заявки'));
 if(ticket.summary)details.append(element('p',ticket.summary));
 if(brief.openQuestions?.length){
  const questions=element('ul');
  for(const question of brief.openQuestions)questions.append(element('li',question));
  details.append(element('h3','Что уточнить'),questions);
 }
 const actions=element('div',undefined,'ticket-actions');
 const label=element('label','Статус заявки'),select=element('select');
 for(const [value,text] of Object.entries(states)){
  const option=element('option',text);option.value=value;select.append(option);
 }
 select.value=ticket.status;
 label.append(select);actions.append(label);
 select.onchange=()=>update(active,{id:ticket.id,status:select.value},select);
 if(externalDelivery){
  const sent=ticket.delivery?.status==='delivered';
  actions.append(element('small',sent?'Передано в CRM':'Ожидает передачи в CRM'));
  if(!sent){
   const retry=element('button','Повторить передачу в CRM');
   retry.type='button';retry.onclick=()=>update(active,{id:ticket.id,retry:true},retry);actions.append(retry);
  }
 }
 article.append(facts,details,actions);
 return article;
}

function renderTickets(active,list,externalDelivery){
 const nextIds=new Set();
 list.forEach((ticket,index)=>{
  nextIds.add(ticket.id);
  const signature=JSON.stringify([ticket,externalDelivery]);
  let entry=active.rows.get(ticket.id);
  if(entry?.signature!==signature){
   const card=ticketCard(active,ticket,externalDelivery);
   if(entry?.card.querySelector('details')?.open)card.querySelector('details').open=true;
   entry?.card.remove();
   entry={signature,card};active.rows.set(ticket.id,entry);
  }
  const current=tickets.children[index];
  if(current!==entry.card)tickets.insertBefore(entry.card,current??null);
 });
 for(const [id,{card}] of active.rows){
  if(!nextIds.has(id)){card.remove();active.rows.delete(id);}
 }
 const incoming=list.filter(ticket=>ticket.status==='new').length;
 const count='Новые: '+incoming+' · Всего: '+list.length;
 if(get('counts').textContent!==count)get('counts').textContent=count;
 document.title=(incoming?'('+incoming+') ':'')+queueTitle;
}

async function loadTickets(active){
 try{
  const result=await request(active,'tickets');
  if(active!==session)return;
  renderTickets(active,result.tickets,result.externalDeliveryConfigured);
  login.hidden=true;controls.hidden=false;
  announce(result.tickets.length?'Список обновляется автоматически.':'Заявок пока нет.');
 }catch(error){
  if(active!==session)return;
  if(active.key&&error.status===401){signOut('Проверьте ключ оператора.',true);return;}
  announce('Не удалось обновить очередь. Повторю запрос автоматически.',true);
 }
}

function refresh(active=session){
 if(!active||active!==session||active.updating)return;
 if(active.pending)return active.pending;
 clearTimeout(active.timer);
 active.pending=loadTickets(active).finally(()=>{
  active.pending=undefined;
  if(active!==session)return;
  if(active.refreshQueued){
   active.refreshQueued=false;
   refresh(active);
  }else{
   active.timer=setTimeout(()=>refresh(active),document.hidden?15_000:refreshInterval);
  }
 });
 return active.pending;
}

async function update(active,data,control){
 if(active!==session||active.updating){
  if(data.status)control.value=control.closest('article').dataset.status;
  return;
 }
 active.updating=true;control.disabled=true;
 try{
  await active.pending;
  if(active!==session)return;
  await request(active,'update',data);
 }catch(error){
  if(active!==session)return;
  if(error.status===401){signOut('Проверьте ключ оператора.',true);return;}
  if(data.status)control.value=control.closest('article').dataset.status;
  announce(error.message,true);
  return;
 }finally{
  active.updating=false;control.disabled=false;
 }
 await refresh(active);
}

login.onsubmit=event=>{
 event.preventDefault();
 const key=tokenInput.value.trim();
 if(!key)return;
 if(session){clearTimeout(session.timer);session.controller.abort();}
 session={key,controller:new AbortController(),rows:new Map()};
 tokenInput.value='';announce('Открываю очередь…');
 refresh(session);
};
get('refresh').onclick=()=>refresh();
get('logout').onclick=()=>signOut();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('storage',event=>{
 if(event.key!==ticketRefreshKey||!event.newValue||!session)return;
 if(session.pending)session.refreshQueued=true;
 else refresh(session);
});

if(operatorMode){
 login.hidden=false;
 get('logout').hidden=false;
 get('operator-mode').textContent='Открытый список';
 get('operator-mode').href='/specialist.html';
}else{
 session={controller:new AbortController(),rows:new Map()};
 refresh(session);
}
