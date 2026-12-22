import {ServiceError} from './llm.mjs';
export function storageConfigured(env=process.env){return Boolean(env.DATABASE_URL||!env.VERCEL);}
export async function createRuntimeStore(env=process.env){
  if(env.DATABASE_URL){
    const {createPostgresStore}=await import('./postgres-store.mjs');
    return createPostgresStore(env.DATABASE_URL,undefined,env.VERCEL_ENV==='preview');
  }
  if(env.VERCEL)throw new ServiceError('Подключите постоянную базу данных в настройках проекта Vercel.');
  const {createStore}=await import('./store.mjs');
  return createStore(env.DATABASE_PATH);
}
