import {demoCompanies,parseInn,validInn} from '../public/domain.mjs';
import {ServiceError} from './llm.mjs';

const dadataUrl='https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party';
const publicRegistryUrl='https://kontragentpro.ru/api/v2/companies/';
const taxRegistryOrigin='https://bo.nalog.gov.ru';
const clean=(value,limit=240)=>typeof value==='string'?value.trim().slice(0,limit)||undefined:undefined;

function registrationDate(value){
  if(typeof value!=='number'&&typeof value!=='string')return undefined;
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toISOString().slice(0,10):undefined;
}

async function responseData(fetcher,url,options,timeout=5000){
  const response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(timeout)});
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

// A dated public registry extract for the walkthrough. Never infer current status from it.
const extracts={
  '2222058686':{name:'ООО "НОВЭКС"',ogrn:'1062222038812',okved:'47.19',
    activity:'Торговля розничная прочая в неспециализированных магазинах',
    activitySourceId:6185299,extractDate:'2026-12-21'}
};
async function readTaxActivity(company,fetcher){
  if(company.okved||company.activity)return company;
  try{
    const query=new URLSearchParams({query:company.inn,page:'0'});
    const options={headers:{Accept:'application/json'}};
    const data=await responseData(fetcher,taxRegistryOrigin+'/advanced-search/organizations/search?'+query,options,3500);
    const entry=data?.content?.find(item=>typeof item?.inn==='string'&&item.inn.replace(/<\/?strong>/gi,'')===company.inn&&
      (!company.ogrn||item.ogrn===company.ogrn));
    if(entry&&typeof entry.okved2==='string'&&/^\d{2}(?:\.\d{1,2}){0,2}$/.test(entry.okved2)){
      const fallback=company.manual?formatCompany(company.inn,'fns_bfo',{name:entry.shortName,ogrn:entry.ogrn,status:entry.statusCode}):company;
      if(!fallback)return company;
      const id=Number.isSafeInteger(entry.id)?entry.id:undefined;
      let activity;
      if(id){
        try{
          const details=await responseData(fetcher,taxRegistryOrigin+'/nbo/organizations/'+id,options,2000);
          if(details?.inn===company.inn&&details.okved2?.id===entry.okved2)activity=clean(details.okved2.name);
        }catch{}
      }
      return {...fallback,okved:entry.okved2,activity,activitySource:'fns_bfo',activitySourceId:id};
    }
  }catch{
    const extract=extracts[company.inn];
    if(extract&&company.lookupStatus!=='not_found'&&(!company.ogrn||company.ogrn===extract.ogrn)){
      const base=company.manual?formatCompany(company.inn,'fns_bfo',extract):company;
      return {...base,okved:extract.okved,activity:extract.activity,extractDate:extract.extractDate,
        activitySource:'fns_bfo',activitySourceId:extract.activitySourceId};
    }
  }
  return company;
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
        if(company)return readTaxActivity(company,fetcher);
      }
    }catch{}
  }

  try{
    const headers={Accept:'application/json'};
    if(env.KONTRAGENTPRO_API_KEY)headers.Authorization='Bearer '+env.KONTRAGENTPRO_API_KEY;
    const data=await responseData(fetcher,publicRegistryUrl+inn,{headers});
    if(data===null)return readTaxActivity({inn,manual:true,lookupStatus:'not_found'},fetcher);
    if(data.inn!==inn)return readTaxActivity({inn,manual:true,lookupStatus:'unavailable'},fetcher);
    const company=formatCompany(inn,'kontragentpro',{
      name:data.name?.short,fullName:data.name?.full,kpp:data.kpp,ogrn:data.ogrn,
      registered:clean(data.address)??data.address?.full??data.address?.value,
      okved:clean(data.okved)??data.okved?.code,activity:data.okved?.name??data.okved_name,
      legalForm:clean(data.opf)??data.opf?.name,region:clean(data.region)??data.region?.name,
      status:data.status,registrationDate:data.registration_date??data.registered_at
    });
    return readTaxActivity(company??{inn,manual:true,lookupStatus:'unavailable'},fetcher);
  }catch{return readTaxActivity({inn,manual:true,lookupStatus:'unavailable'},fetcher);}
}
