import {priceBreakdown,money,formatVisit,ticketRefreshKey,ticketAccessPrefix,ticketReferenceInput} from './domain.mjs';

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
 const url=active.key?'/api/operator/'+path:data?'/api/session/demo-status':'/api/requests';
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
 login.hidden=false;controls.hidden=true;tickets.replaceChildren();get('query').value='';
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
 const cost=brief.cost??priceBreakdown(brief.plan,brief.replaceRouter);
 if(cost){
  fact('Первый месяц',money(cost.first));
  fact('За первый год',money(cost.year));
  fact('Из них за роутер',money(cost.equipment));
  fact('Монтаж','Стоимость уточняется');
 }
 const analysis=element('section',undefined,'analysis');
 analysis.append(element('h3','Сводка Арни'),element('small',['ai_gateway','yandex_ai_studio'].includes(ticket.summarySource)?'Подготовлено ИИ · проверьте по заявке':'По ответам клиента'));
 for(const [title,value] of [['Потребность',ticket.summary],['Рекомендация',ticket.recommendation],['Спросить при звонке',ticket.question]]){
   if(value)analysis.append(element('strong',title),element('p',value));
 }
 content.append(facts,analysis);
 function addList(title,items){
  if(!items?.length)return;
  const section=element('section'),questions=element('ul');
  for(const item of items)questions.append(element('li',item));
  section.append(element('h3',title),questions);content.append(section);
 }
 addList('Требования',brief.requirements);
 addList('Что уточнить',brief.openQuestions);
 if(ticket.conversation?.length){
   const log=element('details',undefined,'history'),list=element('div');
   log.append(element('summary','История переписки до отправки · '+ticket.conversation.length));
   if(ticket.earlierOmitted)list.append(element('small','Сохранены последние 200 сообщений.'));
   for(const {role,text} of ticket.conversation){
     const client=role==='user',bubble=element('p',undefined,client?'client':'bot');
     bubble.append(element('b',client?'Клиент':'Арни'),text);list.append(bubble);
   }
   log.append(list);content.append(log);
 }
 return content;
}

function category(ticket){
 return (ticket.brief?ticket.brief.company:ticket.subject==='Подключение для бизнеса')?'business':'home';
}

function ticketCard(active,ticket,externalDelivery){
 const article=element('article',undefined,'ticket');
 article.dataset.status=ticket.status;
 const details=element('details'),head=element('summary',undefined,'ticket-head');
 const business=category(ticket)==='business',reference=ticket.publicId??ticket.id;
 const title=element('span'),tariff=ticket.brief?.plan?.name??ticket.tariff;
 title.append(element('strong',ticket.brief?.company?.name??ticket.contact?.name??(business?'Для бизнеса':'Для дома')),element('small','№ '+reference));
 const datetime=active.key?ticket.createdAt:ticket.date;
 const timestamp=element('time',(active.key?dateFormat:dayFormat).format(new Date(datetime)),'date');
 timestamp.dateTime=datetime;
 head.append(title,element('span',tariff??'На расчёт','tariff'),timestamp,element('span',states[ticket.status],'badge'));
 details.append(head);article.append(details);
 if(!active.key){
  const hint=element('p',active.personalDemo?'Эта заявка отправлена из другого браузера. Подробности и переписка доступны только отправителю.':'Полные сведения доступны в браузере отправителя или после входа менеджера.','hint');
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
    title.firstElementChild.textContent=owned.brief.company?.name??owned.contact.name;
    details.replaceChildren(details.firstElementChild,ticketDetails({...owned,publicId:ticket.id}));
    if(active.personalDemo)details.append(statusActions(active,owned,false,access));
    loaded=true;
   }catch{
    if(details.isConnected)hint.textContent='Не удалось загрузить полные сведения. Закройте заявку и откройте снова или воспользуйтесь режимом менеджера.';
   }finally{loading=false;}
  };
  return article;
 }
 details.append(ticketDetails(ticket),statusActions(active,ticket,externalDelivery,{id:ticket.id}));
 return article;
}

function statusActions(active,ticket,externalDelivery,credentials){
 const actions=element('div',undefined,'ticket-actions');
 const label=element('label','Статус заявки'),select=element('select');
 for(const [value,text] of Object.entries(states)){
  const option=element('option',text);option.value=value;select.append(option);
 }
 select.value=ticket.status;
 label.append(select);actions.append(label);
 select.onchange=()=>update(active,{...credentials,status:select.value},select);
 if(externalDelivery){
  const sent=ticket.delivery?.status==='delivered';
  actions.append(element('small',sent?'Передано в CRM':'Ожидает передачи в CRM'));
  if(!sent){
   const retry=element('button','Повторить передачу в CRM');
   retry.type='button';retry.onclick=()=>update(active,{id:ticket.id,retry:true},retry);actions.append(retry);
  }
 }
 return actions;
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
  entry.ticket=ticket;
  const current=tickets.children[index];
  if(current!==entry.card)tickets.insertBefore(entry.card,current??null);
 });
 for(const [id,{card}] of active.rows){
  if(!nextIds.has(id)){card.remove();active.rows.delete(id);}
 }
 const incoming=list.filter(ticket=>ticket.status==='new').length;
 filterList(active);
 document.title=(incoming?'('+incoming+') ':'')+queueTitle;
}

function filterList(active){
 const query=get('query').value.trim().toLowerCase().replace(/^№\s*/,'');
 const kind=get('kind').value,status=get('segments').querySelector('[aria-pressed=true]').dataset.filter;
 let count=0;
 for(const {card,ticket} of active.rows.values()){
   const text=[ticket.publicId??ticket.id,ticket.tariff,ticket.brief?.plan?.name,ticket.brief?.address,
     ticket.contact?.name,ticket.contact?.value,ticket.brief?.company?.name].join(' ').toLowerCase();
   card.hidden=(status!=='all'&&ticket.status!==status)||(kind&&category(ticket)!==kind)||!text.includes(query);
   if(!card.hidden)count++;
 }
 get('counts').textContent=count===active.rows.size?count:count+' из '+active.rows.size;
 get('empty').hidden=count>0;
 get('empty').textContent=active.rows.size?'По этим условиям заявок нет. Измените фильтры.':'Заявок пока нет. После отправки из чата первая заявка появится здесь.';
}
get('query').oninput=get('kind').onchange=()=>{if(session)filterList(session);};
for(const button of get('segments').children)button.onclick=()=>{
 for(const item of get('segments').children)item.setAttribute('aria-pressed',String(item===button));
 if(session)filterList(session);
};

function bar(label,value,total){
 const row=element('div',undefined,'bar'),track=element('div',undefined,'track'),fill=element('i');
 fill.style.width=(100*value/(total||1))+'%';track.append(fill);
 row.append(element('span',label),track,element('b',value));return row;
}

function showMetrics(stats,list){
 const {annual,priced,sent,started,active,idle,stages}=stats;
 get('annual').textContent=money(annual);
 get('basis').textContent='Домашних заявок с расчётом — '+priced+'. Сумма за 12 месяцев с оборудованием, без монтажа.';
 get('conversion').replaceChildren(started?Math.round(100*sent/started)+'%':'—',element('small',sent+' из '+started));
 const fills=[sent,active].map(n=>{const fill=element('i');fill.style.width=(100*n/(started||1))+'%';return fill;});
 get('funnel').replaceChildren(...fills);
 get('progress').textContent='С заявкой — '+sent+' · Активны — '+active+' · Без ответа — '+idle;
 const counts=new Map();
 for(const ticket of list){
  const name=ticket.brief?.plan?.name??ticket.tariff;
  if(name)counts.set(name,(counts.get(name)??0)+1);
 }
 const plans=Array.from(counts).sort((a,b)=>b[1]-a[1]);
 get('popular').replaceChildren(...(plans.length?plans.map(([name,value])=>bar(name,value,priced)): [element('p','Пока нет выбранных тарифов.')]));
 get('idle-label').textContent='Где остановились клиенты · '+idle+' без ответа более 30 минут';
 const labels={company:'Компания',address:'Адрес',needs:'Нагрузка',router:'Роутер',plan:'Тариф',review:'Оформление'};
 get('stages').replaceChildren(...Object.entries(labels).map(([key,title])=>bar(title,stages[key]??0,idle)));
}

async function loadTickets(active){
 try{
  const result=await request(active,'tickets');
  if(active!==session)return;
  active.personalDemo=result.personalDemo;
  get('operator-mode').hidden=Boolean(result.personalDemo);
  renderTickets(active,result.tickets,result.externalDeliveryConfigured);
  login.hidden=true;controls.hidden=false;
  showMetrics(result.analytics,result.tickets);
  announce('Обновлено в '+new Date().toLocaleTimeString('ru-RU')+' · Автообновление');
  const id=location.hash.slice(1);
  if(!active.key&&id&&!active.opened&&active.rows.has(id)){
    const card=active.rows.get(id).card;
    card.querySelector('details').open=true;active.opened=true;
    card.scrollIntoView({block:'start'});
  }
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
 announce('Введите ключ, чтобы работать со всеми карточками.');
 get('query').placeholder='Имя, номер или адрес';
 login.hidden=false;
 get('logout').hidden=false;
 get('operator-mode').textContent='Открытый список';
 get('operator-mode').href='/specialist.html';
}else{
 session={controller:new AbortController(),rows:new Map()};
 refresh(session);
}
