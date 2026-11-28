import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createPostgresStore} from './postgres-store.mjs';
import {createService} from './service.mjs';

test('Postgres persists sessions across service instances, rejects competing revisions and saves one ticket per request',async()=>{
 const db=new PGlite();
 const query=async(text,params)=>(await db.query(text,params)).rows;
 const sql={query,transaction:fn=>db.transaction(async tx=>{
   const steps=fn({query:(text,params)=>()=>tx.query(text,params)});
   const results=[];for(const step of steps)results.push((await step()).rows);return results;
 })};
 try{
  const store=await createPostgresStore(undefined,sql);
  const second=await createPostgresStore(undefined,sql);
  const service=createService({store,llm:{configured:false},env:{}});
  const other=createService({store:second,llm:{configured:false},env:{}});
  let s=await service.create('home');
  const credentials=()=>({sessionId:s.sessionId,sessionToken:s.sessionToken,revision:s.revision});
  const updates=await Promise.allSettled([
    service.update({...credentials(),fields:{address:'пр. Медиков, 3',addressConfirmed:true}}),
    other.update({...credentials(),fields:{address:'ул. Репищева, 20',addressConfirmed:true}})
  ]);
  assert.equal(updates.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(updates.find(r=>r.status==='rejected').reason.status,409);
  s={...s,...await other.read(credentials())};
  s={...s,...await service.update({...credentials(),fields:{address:'пр. Медиков, 3',addressConfirmed:true,people:4,calls:true,video:true,games:true,routerModel:'TP-Link TL-WR841N',plan:'giga'}})};
  assert.equal(s.view.equipment.cableCeiling,100);
  const request={...credentials(),requestId:'postgres-test-request-1',consent:true,contact:{contactName:'Тест',contact:'test@example.com'}};
  const [a,b]=await Promise.all([service.ticket(request),other.ticket(request)]);
  assert.equal(a.ticket.id,b.ticket.id);
  assert.equal((await other.tickets()).tickets.length,1);
  await other.operator({id:a.ticket.id,status:'in_progress'});
  await store.patchTicket(a.ticket.id,{delivery:{status:'delivered'}});
  const saved=await second.ticket(a.ticket.id);
  assert.equal(saved.status,'in_progress');assert.equal(saved.delivery.status,'delivered');
  const staleRevision=s.revision;
  s={...s,...await other.update({...credentials(),fields:{people:3}})};
  assert.equal(await store.createTicket({...saved,id:'stale-ticket'},'postgres-stale-request',staleRevision),null);
  await assert.rejects(other.read({sessionId:s.sessionId,sessionToken:'wrong-token'}),e=>e.status===404);
 }finally{await db.close();}
});
