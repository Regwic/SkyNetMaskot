import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('HTTP handles Vercel rewrites, parsed JSON and local API through specialist queue',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'luch-http-'));
 process.env.DATABASE_PATH=join(directory,'test.sqlite');process.env.OPS_TOKEN='test-operator';
 delete process.env.DATABASE_URL;delete process.env.YANDEX_API_KEY;
 const {handler}=await import('../server.mjs');
 async function request(path,{method='GET',body,parsed=false,headers={}}={}){
   const req=Readable.from(body&&!parsed?[Buffer.from(JSON.stringify(body))]:[]);
   Object.assign(req,{url:path,method,headers:{host:'test.example',...headers},socket:{remoteAddress:'127.0.0.1'}});
   if(parsed)req.body=body;
   let status,payload;
   const res={setHeader(){},writeHead(code){status=code;},end(data){payload=JSON.parse(data);}};
   await handler(req,res);return {status,data:payload};
 }
 try{
   process.env.VERCEL='1';
   const config=await request('/api/index?route=config');assert.equal(config.status,200);assert.equal(config.data.backend,false);
   const lookup=await request('/api/index?route=address-suggestions',{method:'POST',parsed:true,body:{query:'Магнитогорска'}});
   assert.equal(lookup.status,200);
   assert.ok(lookup.data.addresses.some(address=>address.startsWith('ул. Магнитогорская, ')));
   assert.equal((await request('/api/index?route=operator/tickets')).status,401);
   assert.equal((await request('/api/index?route=session',{method:'POST',parsed:true,body:{mode:'home'}})).status,503);
   delete process.env.VERCEL;
   const unknown=(await request('/api/session',{method:'POST',body:{mode:'home'},parsed:true})).data;
   const result=await request('/api/session/update',{method:'POST',body:{
     sessionId:unknown.sessionId,sessionToken:unknown.sessionToken,revision:unknown.revision,
     fields:{address:lookup.data.addresses[0],addressConfirmed:true}
   }});
   assert.equal(result.status,200);
   assert.equal(result.data.view.next,'people');
   assert.equal(result.data.view.coverage,'available');
   let s=(await request('/api/session',{method:'POST',body:{mode:'home'},parsed:true})).data;
   const credentials=()=>({sessionId:s.sessionId,sessionToken:s.sessionToken,revision:s.revision});
   const fields={address:'пр. Медиков, 3',addressConfirmed:true,people:4,calls:true,video:true,games:true,routerModel:'TP-Link TL-WR841N',plan:'giga'};
   const update=await request('/api/session/update',{method:'POST',body:{...credentials(),fields}});assert.equal(update.status,200);s={...s,...update.data};
   const data={...credentials(),requestId:'http-test-request-0001',consent:true,contact:{contactName:'Тест',contact:'test@example.com'},
     visit:{date:'2099-12-15',slot:'exact',time:'18:30'}};
   const first=await request('/api/ticket',{method:'POST',body:data,parsed:true});assert.equal(first.status,200);
   const again=await request('/api/ticket',{method:'POST',body:data});assert.equal(first.data.ticket.id,again.data.ticket.id);
   const queue=await request('/api/operator/tickets',{headers:{authorization:'Bearer test-operator'}});assert.equal(queue.status,200);assert.equal(queue.data.tickets.length,1);
   assert.deepEqual(queue.data.tickets[0].brief.visit,{date:'2099-12-15',start:'18:30',timeZone:'Europe/Moscow'});
   const overview=await request('/api/requests');
   assert.equal(overview.status,200);
   assert.equal(overview.data.tickets.length,1);
   const [listed]=overview.data.tickets;
   assert.deepEqual(Object.keys(listed).sort(),['date','id','speed','status','subject','tariff']);
   assert.equal(listed.id,first.data.publicId);
   assert.equal(queue.data.tickets[0].publicId,listed.id);
   assert.equal(listed.tariff,'Гигабит');
   assert.match(listed.id,/^[0-9A-F]{12}$/);
   assert.equal(listed.date,first.data.ticket.createdAt.slice(0,10));
   assert.equal(listed.status,'new');
   assert.equal(listed.subject,'Подключение домашнего интернета');
   const ticketId=first.data.ticket.id;
   const owned=await request('/api/session/ticket',{method:'POST',body:{...credentials(),ticketId}});
   assert.equal(owned.status,200);
   assert.equal(owned.data.ticket.contact.value,'test@example.com');
   const foreign=await request('/api/session/ticket',{method:'POST',body:{
     sessionId:unknown.sessionId,sessionToken:unknown.sessionToken,ticketId
   }});
   assert.equal(foreign.status,404);
   assert.equal((await request('/api/session/ticket',{method:'POST',body:{ticketId}})).status,422);
   assert.equal((await request('/api/operator/update',{method:'POST',body:{id:first.data.ticket.id,status:'completed'}})).status,401);
   assert.equal((await request('/api/operator/update',{method:'POST',body:{id:first.data.ticket.id,status:'completed'},headers:{authorization:'Bearer test-operator'}})).status,200);
   assert.deepEqual((await request('/api/requests')).data.tickets,[{...listed,status:'completed'}]);
 }finally{delete process.env.VERCEL;await rm(directory,{recursive:true,force:true});}
});
