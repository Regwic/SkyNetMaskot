const base=(window.LUCH_API_BASE||'').replace(/\/$/,'');
let token='';
const status=document.getElementById('status'),tickets=document.getElementById('tickets');
const element=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
async function request(path,data){
 const response=await fetch(base+'/api/operator/'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
 const result=await response.json();if(!response.ok)throw new Error(result.error);return result;
}
async function refresh(){
 try{
 const result=await request('tickets');tickets.replaceChildren();
 for(const ticket of result.tickets){
   const article=element('article','');
   article.append(element('h2',ticket.brief.subject),element('small',ticket.id+' · '+ticket.createdAt),element('p',ticket.contact.name+' · '+ticket.contact.value),element('p',ticket.brief.address));
   article.append(element('h3',ticket.summarySource==='yandex_ai_studio'?'Описание DeepSeek для проверки':'Описание по проверенным полям'),element('pre',ticket.summary));
   article.append(element('h3','Подтверждённые факты'),element('pre',JSON.stringify(ticket.brief,null,2)),element('p','Внешняя передача: '+ticket.delivery.status));
   const select=element('select','');
   for(const [value,label] of [['new','Новая'],['in_progress','В работе'],['completed','Завершена']]){const option=element('option',label);option.value=value;select.append(option);}
   select.value=ticket.status;select.onchange=async()=>{try{await request('update',{id:ticket.id,status:select.value});status.textContent='Статус сохранён';}catch(error){status.textContent=error.message;await refresh();}};
   const retry=element('button','Повторить внешнюю передачу');retry.onclick=async()=>{retry.disabled=true;try{await request('update',{id:ticket.id,retry:true});await refresh();}catch(error){status.textContent=error.message;retry.disabled=false;}};
   article.append(select,retry);tickets.append(article);
 }
 status.textContent=result.tickets.length?'Заявок: '+result.tickets.length:'Очередь пуста';
 }catch(error){status.textContent=error.message;}
}
document.getElementById('login').onsubmit=event=>{event.preventDefault();token=document.getElementById('token').value;document.getElementById('token').value='';refresh();};
