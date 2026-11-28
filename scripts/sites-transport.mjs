import {demoHome,plans,routers,validInn,demoCompanies,normalizeVisit} from './domain.mjs';
import {lookupRouter} from './router-check.mjs';

export async function api(path,data){
  if(path==='interpret')return {};
  if(path==='plan')return {manual:true};
  if(path==='company'){
    if(!validInn(data.inn))throw new Error('Проверьте десять цифр ИНН');
    return demoCompanies[data.inn]??{manual:true};
  }
  if(path!=='draft'||!data.address?.trim())throw new Error('Проверьте данные заявки');
  let record={...data};
  if(data.kind==='home'){
    const house=demoHome(data.address);
    if(!house?.plans.includes(data.plan)||!Object.hasOwn(routers,data.router))throw new Error('Проверьте тариф и оборудование');
    const scheduling=normalizeVisit(data.visit);
    if(scheduling.error)throw new Error(scheduling.error);
    record={...record,plan:plans[data.plan],router:data.replace===true?routers.new:lookupRouter(data.routerModel,data.router),visit:scheduling.visit};
  }
  const id=crypto.randomUUID();
  localStorage.setItem('luch-draft-'+id,JSON.stringify(record));
  return {id,record};
}
