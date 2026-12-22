import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
export function createStore(filename='.data/luch.sqlite'){
  if(filename!==':memory:')mkdirSync(dirname(filename),{recursive:true});
  const db=new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, token TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, request_id TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(session_id,request_id));');
  return {
    createSession(state,token){db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(state.id,token,0,JSON.stringify(state));},
    session(id,token){const row=db.prepare('SELECT * FROM sessions WHERE id=? AND token=?').get(id,token);return row?{...JSON.parse(row.data),revision:row.revision}:null;},
    updateSession(state){const revision=state.revision+1;const result=db.prepare('UPDATE sessions SET data=?, revision=? WHERE id=? AND revision=?').run(JSON.stringify(state),revision,state.id,state.revision);if(!result.changes)return false;state.revision=revision;return true;},
    ticketFor(session,id){const row=db.prepare('SELECT data FROM tickets WHERE session_id=? AND request_id=?').get(session,id);return row?JSON.parse(row.data):null;},
    createTicket(ticket,requestId,expectedRevision){db.prepare('INSERT INTO tickets SELECT ?,?,?,?,?,? FROM sessions WHERE id=? AND revision=? ON CONFLICT(session_id,request_id) DO NOTHING').run(ticket.id,ticket.sessionId,requestId,ticket.createdAt,ticket.status,JSON.stringify(ticket),ticket.sessionId,expectedRevision);return this.ticketFor(ticket.sessionId,requestId);},
    tickets(){return db.prepare('SELECT data FROM tickets ORDER BY created_at DESC, id DESC').all().map(row=>JSON.parse(row.data));},
    funnel(cutoff){
      return db.prepare(`SELECT json_extract(s.data,'$.stage') stage,
        CASE WHEN t.session_id IS NOT NULL THEN 'sent'
             WHEN json_extract(s.data,'$.updatedAt') < ? THEN 'idle' ELSE 'active' END outcome, COUNT(*) total
        FROM sessions s LEFT JOIN (SELECT DISTINCT session_id FROM tickets) t ON t.session_id=s.id
        WHERE s.revision>0 AND json_extract(s.data,'$.updatedAt') IS NOT NULL GROUP BY 1,2`).all(cutoff);
    },
    ticketIndex(){
      return db.prepare(`SELECT id,created_at,status,json_extract(data,'$.brief.subject') AS subject,
        json_extract(data,'$.brief.plan.name') AS tariff,json_extract(data,'$.brief.replaceRouter') AS replacement,json_extract(data,'$.brief.cost.year') AS annual FROM tickets ORDER BY created_at DESC,id DESC`).all();
    },
    ticket(id){const row=db.prepare('SELECT data FROM tickets WHERE id=?').get(id);return row?JSON.parse(row.data):null;},
    patchTicket(id,patch){const ticket=this.ticket(id);if(!ticket)return null;Object.assign(ticket,patch);db.prepare('UPDATE tickets SET status=?,data=? WHERE id=?').run(ticket.status,JSON.stringify(ticket),ticket.id);return ticket;},
    close(){db.close();}
  };
}
