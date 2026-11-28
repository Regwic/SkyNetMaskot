import {demoCompanies,parseInn,validInn} from '../public/domain.mjs';
import {ServiceError} from './llm.mjs';

const dadataUrl='https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party';
const publicRegistryUrl='https://kontragentpro.ru/api/v2/companies/';
const clean=(value,limit=240)=>typeof value==='string'?value.trim().slice(0,limit)||undefined:undefined;

function registrationDate(value){
  if(typeof value!=='number'&&typeof value!=='string')return undefined;
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toISOString().slice(0,10):undefined;
}

async function responseData(fetcher,url,options){
  const response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(5000)});
  if(response.status===404)return null;
  if(!response.ok)throw new Error('Company registry request failed');
  return response.json();
}

function formatCompany(inn,source,record){
  const name=clean(record.name,300)??clean(record.fullName,300);
  if(!name)return null;
  const okved=clean(record.okved,20);
  return {inn,source,name,fullName:clean(record.fullName,420),registered:clean(record.registered,400),
    kpp:clean(record.kpp,9),ogrn:clean(record.ogrn,13),okved,activity:clean(record.activity),
    legalForm:clean(record.legalForm),region:clean(record.region),
    status:clean(record.status,40)?.toUpperCase(),registrationDate:registrationDate(record.registrationDate),
    profile:okved?.startsWith('56.')?'restaurant':okved==='74.10'?'studio':'other'};
}

export async function lookupCompany(value,{env=process.env,fetcher=fetch}={}){
  const inn=parseInn(value);
  if(!validInn(inn))throw new ServiceError('Введите действительный ИНН юрлица из 10 цифр.',422,'INVALID_INN');
  if(demoCompanies[inn])return {...demoCompanies[inn],inn,source:'demo'};

  if(env.DADATA_TOKEN){
    try{
      const result=await responseData(fetcher,dadataUrl,{method:'POST',
        headers:{Authorization:'Token '+env.DADATA_TOKEN,'Content-Type':'application/json'},
        body:JSON.stringify({query:inn,type:'LEGAL',branch_type:'MAIN',count:1})});
      const data=result?.suggestions?.[0]?.data;
      if(data?.inn===inn){
        const main=Array.isArray(data.okveds)?data.okveds.find(record=>record.main):null;
        const company=formatCompany(inn,'dadata',{name:data.name?.short_with_opf,fullName:data.name?.full_with_opf,
          registered:data.address?.data?.source??data.address?.value,kpp:data.kpp,ogrn:data.ogrn,okved:data.okved,
          activity:main?.name,legalForm:data.opf?.full,region:data.address?.data?.region_with_type,
          status:data.state?.status,registrationDate:data.state?.registration_date});
        if(company)return company;
      }
    }catch{}
  }

  try{
    const headers={Accept:'application/json'};
    if(env.KONTRAGENTPRO_API_KEY)headers.Authorization='Bearer '+env.KONTRAGENTPRO_API_KEY;
    const data=await responseData(fetcher,publicRegistryUrl+inn,{headers});
    if(data===null)return {inn,manual:true,lookupStatus:'not_found'};
    if(data.inn!==inn)return {inn,manual:true,lookupStatus:'unavailable'};
    const company=formatCompany(inn,'kontragentpro',{
      name:data.name?.short,fullName:data.name?.full,kpp:data.kpp,ogrn:data.ogrn,
      registered:clean(data.address)??data.address?.full??data.address?.value,
      okved:clean(data.okved)??data.okved?.code,activity:data.okved?.name??data.okved_name,
      legalForm:clean(data.opf)??data.opf?.name,region:clean(data.region)??data.region?.name,
      status:data.status,registrationDate:data.registration_date??data.registered_at
    });
    return company??{inn,manual:true,lookupStatus:'unavailable'};
  }catch{return {inn,manual:true,lookupStatus:'unavailable'};}
}
