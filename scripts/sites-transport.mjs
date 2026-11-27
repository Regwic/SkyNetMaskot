import {addresses,plans,routers,validInn,demoCompanies} from './domain.mjs';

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
    const house=addresses.find(item=>item.name===data.address);
    if(!house?.plans.includes(data.plan)||!Object.hasOwn(routers,data.router))throw new Error('Проверьте тариф и оборудование');
    record={...record,plan:plans[data.plan],router:routers[data.router]};
  }
  const id=crypto.randomUUID();
  localStorage.setItem('luch-draft-'+id,JSON.stringify(record));
  return {id,record};
}
