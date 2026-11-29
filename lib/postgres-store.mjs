import {neon} from '@neondatabase/serverless';

export async function createPostgresStore(url,sql=neon(url)){
  const schema=[`CREATE TABLE IF NOT EXISTS luch_sessions(
    id TEXT PRIMARY KEY, token TEXT NOT NULL, revision INTEGER NOT NULL, data JSONB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS luch_tickets(
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES luch_sessions(id), request_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL, status TEXT NOT NULL, data JSONB NOT NULL, UNIQUE(session_id,request_id))`,
  'CREATE INDEX IF NOT EXISTS luch_tickets_created_at ON luch_tickets(created_at DESC)'];
  await sql.transaction(tx=>[tx.query('SELECT pg_advisory_xact_lock(694105)'),...schema.map(statement=>tx.query(statement))]);
  return {
    async createSession(state,token){
      await sql.query('INSERT INTO luch_sessions VALUES($1,$2,0,$3::jsonb)',[state.id,token,JSON.stringify(state)]);
    },
    async session(id,token){
      const [row]=await sql.query('SELECT revision,data FROM luch_sessions WHERE id=$1 AND token=$2',[id,token]);
      return row?{...row.data,revision:row.revision}:null;
    },
    async updateSession(state){
      const rows=await sql.query('UPDATE luch_sessions SET data=$1::jsonb,revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING revision',[JSON.stringify(state),state.id,state.revision]);
      if(!rows.length)return false;state.revision=rows[0].revision;return true;
    },
    async ticketFor(session,id){
      const [row]=await sql.query('SELECT data FROM luch_tickets WHERE session_id=$1 AND request_id=$2',[session,id]);
      return row?.data??null;
    },
    async createTicket(ticket,requestId,expectedRevision){
      const [row]=await sql.query(`WITH checked AS (
        SELECT id FROM luch_sessions WHERE id=$2 AND revision=$7 FOR UPDATE
      ) INSERT INTO luch_tickets(id,session_id,request_id,created_at,status,data)
        SELECT $1,id,$3,$4::timestamptz,$5,$6::jsonb FROM checked
        ON CONFLICT(session_id,request_id) DO NOTHING RETURNING data`,
        [ticket.id,ticket.sessionId,requestId,ticket.createdAt,ticket.status,JSON.stringify(ticket),expectedRevision]);
      return row?.data??await this.ticketFor(ticket.sessionId,requestId);
    },
    async tickets(){return (await sql.query('SELECT data FROM luch_tickets ORDER BY created_at DESC, id DESC')).map(row=>row.data);},
    async ticketIndex(){
      return sql.query(`SELECT id,created_at,status,data->'brief'->>'subject' AS subject,
        data->'brief'->'plan'->>'name' AS tariff FROM luch_tickets ORDER BY created_at DESC,id DESC`);
    },
    async ticket(id){const [row]=await sql.query('SELECT data FROM luch_tickets WHERE id=$1',[id]);return row?.data??null;},
    async patchTicket(id,patch){
      const [row]=await sql.query('UPDATE luch_tickets SET status=COALESCE($2,status),data=data || $3::jsonb WHERE id=$1 RETURNING data',[id,patch.status??null,JSON.stringify(patch)]);
      return row?.data??null;
    },
    close(){}
  };
}
