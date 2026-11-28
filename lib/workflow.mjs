import {addresses,plans,routers,demoHome,recommend,ceiling,validInn,parseInn,businessLoad} from '../public/domain.mjs';
import {lookupRouter,assessRouter} from '../public/router-check.mjs';
import {ServiceError} from './llm.mjs';
export const fieldLabels={address:'Адрес подключения',people:'Сколько человек пользуются интернетом',calls:'Одновременные видеозвонки',video:'Фильмы в 4K',games:'Загрузка больших игр',routerModel:'Модель роутера или «не знаю»',name:'Название компании',profile:'Профиль площадки',first:'Число рабочих мест или гостей',second:'Одновременные отправки файлов или число касс',area:'Площадь помещения, м²',zones:'Зоны помещения',contactName:'Как к вам обращаться',contact:'Телефон или email'};
const stringLimits={address:240,routerModel:120,name:300,profile:30,sector:140,zones:500,contactName:100,contact:180};
const booleanKeys=['calls','video','games','replace','companyConfirmed','addressConfirmed'];
const numberLimits={people:[1,30],first:[0,10000],second:[0,10000],area:[1,100000]};
export function cleanFields(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const clean={};
  for(const [key,limit] of Object.entries(stringLimits))if(typeof value[key]==='string')clean[key]=value[key].trim().slice(0,limit);
  for(const key of booleanKeys)if(typeof value[key]==='boolean')clean[key]=value[key];
  for(const [key,[min,max]] of Object.entries(numberLimits))if(typeof value[key]==='number'&&Number.isFinite(value[key])&&value[key]>=min&&value[key]<=max&&(key==='area'||Number.isInteger(value[key])))clean[key]=value[key];
  if(value.plan&&Object.hasOwn(plans,value.plan))clean.plan=value.plan;
  if(value.router&&Object.hasOwn(routers,value.router))clean.router=value.router;
  if(clean.profile&&!['restaurant','studio','other'].includes(clean.profile))delete clean.profile;
  const inn=parseInn(value.inn);
  if(validInn(inn))clean.inn=inn;
  return clean;
}
export function applyFields(state,patch,source='user'){
  const fields=cleanFields(patch),prior=state.fields;
  if(fields.address!==undefined&&fields.address!==prior.address){delete prior.plan;prior.addressConfirmed=false;}
  if(fields.inn!==undefined&&fields.inn!==prior.inn){
    delete state.company;delete prior.name;delete prior.profile;delete prior.sector;
    delete prior.first;delete prior.second;
    fields.companyConfirmed=false;
  }
  Object.assign(prior,fields);
  if(fields.routerModel!==undefined){
    prior.router=fields.routerModel?lookupRouter(fields.routerModel).id:undefined;
    prior.replace=false;
  }
  state.sources??={};
  for(const key of Object.keys(fields))state.sources[key]=source;
  return state;
}
function businessContext(state){
  const {company,fields}=state;
  const proposal=company?.analysis?.proposal;
  const fallback=businessLoad[proposal||fields.sector?'other':fields.profile]??businessLoad.other;
  return {
    sector:fields.sector||proposal?.sector||company?.activity||null,
    source:fields.sector?'user':proposal?'ai':company?.activity?'registry':null,
    basis:proposal?.basis,
    recommendation:proposal?.recommendation,
    first:proposal?.first?.label??fallback.first,
    second:proposal?.second?.label??fallback.second,
    firstQuestion:proposal?.first?.question,
    secondQuestion:proposal?.second?.question
  };
}
export function evaluate(state){
  const f=state.fields,house=demoHome(f.address);
  const missing=[];
  if(state.mode==='business'){
    if(!f.inn&&!f.name)missing.push('inn');
    if(!f.companyConfirmed||!f.name)missing.push('companyConfirmed');
  }
  if(!f.address)missing.push('address');
  else if(!f.addressConfirmed)missing.push('addressConfirmed');
  const coverage=house?'available':'unknown';
  let offers=[];
  if(state.mode==='home'&&house){
    for(const key of ['people','calls','video','games'])if(f[key]===undefined)missing.push(key);
    if(!f.router)missing.push('routerModel');
    offers=recommend(house,f).map(id=>({id,...plans[id]}));
    if(state.sources?.plan!=='user'||!house.plans.includes(f.plan))delete f.plan;
    if(!f.plan)missing.push('plan');
  }
  if(state.mode==='business'){
    for(const key of ['first','second','area','zones'])if(f[key]===undefined||f[key]==='')missing.push(key);
  }
  const selected=house&&f.plan?plans[f.plan]:undefined;
  const assessedPlan=selected??offers[0];
  const routerCheck=state.mode==='home'&&assessedPlan&&f.router?assessRouter(assessedPlan,lookupRouter(f.routerModel,f.router),house.plans):null;
  if(routerCheck?.slowerPlanId&&!offers.some(plan=>plan.id===routerCheck.slowerPlanId)){
    const id=routerCheck.slowerPlanId;
    offers.push({id,...plans[id]});
  }
  // Keep an explicitly selected slower option visible after switching plans.
  if(selected&&offers.length&&!offers.some(plan=>plan.id===f.plan))offers.push({id:f.plan,...selected});
  const equipment=routerCheck&&(selected&&f.replace?{...routers.new,cableCeiling:ceiling(selected,routers.new),verified:true}:routerCheck.own);
  const technical=state.mode==='business';
  const business=technical?businessContext(state):null;
  const ready=missing.length===0;
  return {missing,ready,coverage,offers,selectedPlan:selected??null,equipment,routerCheck,business,technicalCheckRequired:technical,
    next:missing[0]??'review',reply:ready&&routerCheck
      ? f.replace?'В предложении выбран '+routers.new.name+'. Его порты поддерживают скорость тарифа.':routerCheck.message
      : missing[0]==='plan'?[routerCheck?.message,'Я подобрал для вас подходящие тарифы. Выберите один из них.'].filter(Boolean).join('\n\n')
        : nextQuestion(missing[0],state,business)};
}
function nextQuestion(next,state,business){
  const questions={
    inn:'Введите ИНН компании из 10 цифр.',
    companyConfirmed:state.company?.manual?'Проверьте ИНН и укажите название компании.':'Проверьте реквизиты и сферу деятельности компании.',
    address:'Укажите фактический адрес подключения: улицу, дом и при необходимости корпус.',
    addressConfirmed:'Выберите адрес из подсказок или укажите улицу и номер дома.',
    people:'Сколько человек дома будут пользоваться интернетом?',calls:'Бывают ли одновременно несколько видеозвонков?',
    video:'Смотрите фильмы в 4K?',games:'Скачиваете большие игры или другие тяжёлые файлы?',routerModel:'Какая модель роутера? Пришлите фото наклейки с обратной стороны или введите модель. Если не знаете, так и напишите.',
    area:'Какая площадь помещения в квадратных метрах? Можно загрузить планировку.',zones:'Какие зоны есть в помещении? Например, два зала и кухня.'
  };
  if(next==='first')return business?.firstQuestion??(state.fields.profile==='restaurant'?'Сколько гостей одновременно подключаются к Wi-Fi в час пик?':'Сколько рабочих мест нужно подключить?');
  if(next==='second')return business?.secondQuestion??({restaurant:'Сколько касс и платёжных терминалов используют сеть?',
    studio:'Сколько человек одновременно отправляют большие файлы?',
    other:'Сколько посетителей одновременно пользуются гостевым Wi-Fi? Если гостевой сети не нужно, укажите 0.'}[state.fields.profile??'other']);
  if(next)return questions[next];
  return state.mode==='home'?'Подбор готов. Сравните варианты, проверьте оборудование и подтвердите заявку.':'Бриф готов. Проверьте требования и подтвердите заявку на расчёт специалисту.';
}
export function validateTicket(state,contact){
  const view=evaluate(state);
  if(!view.ready)throw new ServiceError(view.next==='plan'?'Сначала выберите тариф.':'Сначала заполните обязательные сведения и подтвердите адрес.',422);
  const clean=cleanFields(contact);
  if(!clean.contactName||!clean.contact||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.contact)||(/^\+?[\d\s()\-]{10,24}$/.test(clean.contact)&&clean.contact.replace(/\D/g,'').length>=10&&clean.contact.replace(/\D/g,'').length<=15)))throw new ServiceError('Укажите имя и корректный телефон или email.',422);
  return {...clean,contact:clean.contact,contactName:clean.contactName};
}
export function specialistBrief(state){
  const f=state.fields,v=evaluate(state);
  const business=v.business;
  const {analysis,...company}=state.company??{};
  const requirements=state.mode==='home'?
    Object.entries({people:'Пользователей',calls:'Одновременные созвоны',video:'Фильмы в 4K',games:'Большие загрузки'}).filter(([key])=>f[key]!==undefined).map(([key,label])=>label+': '+(typeof f[key]==='boolean'?(f[key]?'да':'нет'):f[key])):
    [business.recommendation??(f.profile==='restaurant'?'Отделить гостевой Wi-Fi от касс и рабочих систем.':f.profile==='studio'?
      'Проверить исходящую скорость и проводные подключения рабочих мест.':'Рассчитать нагрузку рабочих мест и гостевого Wi-Fi.'),
      business.first+': '+f.first,business.second+': '+f.second,'Площадь: '+f.area+' м²','Зоны: '+f.zones];
  const openQuestions=[];
  if(v.technicalCheckRequired)openQuestions.push('Подтвердить техническую возможность и стоимость подключения по адресу.');
  if(state.mode==='business')openQuestions.push('Проверить требования к резервному каналу и размещению точек Wi-Fi.');
  if(state.mode==='home'&&v.equipment&&!v.equipment.verified)openQuestions.push('Уточнить модель и ревизию роутера.');
  return {subject:state.mode==='home'?'Подключение домашнего интернета':'Расчёт подключения бизнеса',
    address:f.address,company:f.name?{...company,name:f.name,inn:f.inn,profile:f.profile,sector:business?.sector}:null,
    requirements,plan:v.selectedPlan,equipment:v.equipment,routerCheck:v.routerCheck,replaceRouter:f.replace===true,
    coverage:v.coverage,openQuestions,sources:state.sources,educationalData:true};
}
export const catalog={addresses,plans,routers};
