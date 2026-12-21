import {formatVisit,ticketRefreshKey,ticketAccessPrefix,ticketReferenceInput} from './domain.mjs';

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

async function ownTicketAccess(id){
 try{
  const remembered=JSON.parse(localStorage.getItem(ticketAccessPrefix+id));
  if(remembered)return remembered;
  const stored=JSON.parse(localStorage.getItem('luch-v1'))??{};
  for(const mode of ['home','business']){
   const live=stored[mode]?.live;
   if(!live?.ticket?.id)continue;
   const {id:ticketId}=live.ticket;
   const input=new TextEncoder().encode(ticketReferenceInput(ticketId));
   const digest=await crypto.subtle.digest('SHA-256',input);
   const publicId=Array.from(new Uint8Array(digest).subarray(0,6),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
   if(id===publicId)return {ticketId,sessionId:live.sessionId,sessionToken:live.sessionToken};
  }
 }catch{}
 return null;
}

function ticketDetails(ticket){
 const {brief,contact}=ticket;
 const content=element('div',undefined,'ticket-data');
 const facts=element('dl');
 function fact(label,value){
  if(value===null||value===undefined||value==='')return;
  const item=element('div'),description=element('dd');
  description.append(value);item.append(element('dt',label),description);facts.append(item);
 }
 fact('Номер заявки',ticket.publicId??ticket.id);
 fact('Адрес',brief.address);
 fact('Клиент',contact.name);
 const link=element('a',contact.value);
 link.href=contact.value.includes('@')
  ? 'mailto:'+encodeURIComponent(contact.value).replace('%40','@')
  : 'tel:'+contact.value.replace(/[^+\d]/g,'');
 fact('Связаться',link);
 fact('Компания',brief.company?.name);
 fact('ИНН',brief.company?.inn);
 fact('Сфера деятельности',brief.company?.sector);
 if(brief.plan){
  const {name,speed,price,months,after}=brief.plan;
  fact('Тариф',name+' · '+speed+' Мбит/с');
  fact('Абонентская плата',price+' ₽/мес.'+(months?' первые '+months+' мес., далее '+after+' ₽/мес.':''));
 }
 if(brief.visit)fact('Удобное время визита',formatVisit(brief.visit));
 fact('Роутер',brief.equipment?.name);
 if(brief.equipment?.cableCeiling!=null)fact('Скорость по кабелю','до '+brief.equipment.cableCeiling+' Мбит/с');
 if(brief.equipment)fact('Оборудование',brief.replaceRouter?'Нужен роутер SkyNet':'Клиент оставляет свой роутер');
 content.append(facts);
 const addList=(title,items)=>{
  if(!items?.length)return;
  const questions=element('ul');
  for(const item of items)questions.append(element('li',item));
  content.append(element('h3',title),questions);
 };
 addList('Требования',brief.requirements);
 if(ticket.summary&&ticket.summarySource!=='template')content.append(element('h3','Бриф Арни'),element('p',ticket.summary));
 addList('Что уточнить',brief.openQuestions);
 return content;
}

function ticketCard(active,ticket,externalDelivery){
 const article=element('article',undefined,'ticket');
 article.dataset.status=ticket.status;
 const head=element('div',undefined,'ticket-head');
 head.append(element('h2',active.key?ticket.brief.subject:ticket.subject),element('span',states[ticket.status],'badge'));
 const datetime=active.key?ticket.createdAt:ticket.date;
 const created=new Date(datetime);
 const formatter=active.key?dateFormat:dayFormat;
 const timestamp=element('time',Number.isNaN(created.getTime())?'':formatter.format(created));
 timestamp.dateTime=datetime;
 const meta=element('small');meta.append(timestamp,' · ',ticket.publicId??ticket.id);
 const details=element('details');
 details.append(element('summary','Открыть заявку'));
 article.append(head,meta,details);
 if(!active.key){
  if(ticket.tariff)details.append(element('p','Тариф: '+ticket.tariff+' · '+ticket.speed+' Мбит/с'));
  const hint=element('p','Полные сведения доступны в браузере, из которого отправили заявку, или в режиме менеджера.');
  details.append(hint);
  let loading=false,loaded=false;
  details.ontoggle=async()=>{
   if(!details.open||loading||loaded)return;
   loading=true;
   try{
    const access=await ownTicketAccess(ticket.id);
    if(!access||!details.isConnected)return;
    hint.textContent='Загружаю сведения заявки…';
    const response=await fetch(base+'/api/session/ticket',{
     method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
     body:JSON.stringify(access),signal:AbortSignal.any([active.controller.signal,AbortSignal.timeout(15_000)])
    });
    if(!response.ok)throw new Error('Не удалось открыть заявку.');
    const {ticket:owned}=await response.json();
    if(!details.isConnected)return;
    details.replaceChildren(details.firstElementChild,ticketDetails({...owned,publicId:ticket.id}));
    loaded=true;
   }catch{
    if(details.isConnected)hint.textContent='Не удалось загрузить полные сведения. Закройте заявку и откройте снова или воспользуйтесь режимом менеджера.';
   }finally{loading=false;}
  };
  return article;
 }
 details.append(ticketDetails(ticket));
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
 details.append(actions);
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
