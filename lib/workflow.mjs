import {addresses,plans,routers,findAddress,recommend,ceiling,validInn} from '../public/domain.mjs';
import {ServiceError} from './llm.mjs';
export const fieldLabels={address:'Адрес подключения',people:'Сколько человек пользуются интернетом',calls:'Одновременные видеозвонки',video:'Фильмы в 4K',games:'Загрузка больших игр',routerModel:'Модель роутера или «не знаю»',name:'Название компании',profile:'Профиль площадки',first:'Число рабочих мест или гостей',second:'Одновременные отправки файлов или число касс',area:'Площадь помещения, м²',zones:'Зоны помещения',contactName:'Как к вам обращаться',contact:'Телефон или email'};
const stringLimits={address:240,routerModel:120,name:180,profile:30,zones:500,contactName:100,contact:180,inn:10};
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
  if(clean.inn&&!validInn(clean.inn))delete clean.inn;
  return clean;
}
export function applyFields(state,patch,source='user'){
  const fields=cleanFields(patch),prior=state.fields;
  if(fields.address!==undefined&&fields.address!==prior.address){delete prior.plan;prior.addressConfirmed=false;}
  if(fields.inn!==undefined&&fields.inn!==prior.inn){delete state.company;delete prior.name;delete prior.profile;prior.companyConfirmed=false;}
  Object.assign(prior,fields);
  if(fields.routerModel!==undefined){
    prior.router=/841/i.test(fields.routerModel)?'old':/wr\s*3000/i.test(fields.routerModel)?'new':'unknown';
  }
  state.sources??={};
  for(const key of Object.keys(fields))state.sources[key]=source;
  return state;
}
export function evaluate(state){
  const f=state.fields,house=f.address?findAddress(f.address):undefined;
  const missing=[];
  if(state.mode==='business'){
    if(!f.name)missing.push('name');
    if(!f.profile)missing.push('profile');
    if(!f.companyConfirmed)missing.push('companyConfirmed');
  }
  if(!f.address)missing.push('address');
  else if(!f.addressConfirmed)missing.push('addressConfirmed');
  const coverage=f.address?(house?'available':'check_required'):'unknown';
  let offers=[];
  if(state.mode==='home'&&house){
    for(const key of ['people','calls','video','games'])if(f[key]===undefined)missing.push(key);
    if(!f.router)missing.push('routerModel');
    offers=recommend(house,f).map(id=>({id,...plans[id]}));
    if(f.plan&&!house.plans.includes(f.plan))delete f.plan;
    if((f.plan===undefined||state.sources?.plan!=='user')&&offers.length)f.plan=offers[0].id;
  }
  if(state.mode==='business'){
    for(const key of ['first','second','area','zones'])if(f[key]===undefined||f[key]==='')missing.push(key);
  }
  const selected=house&&f.plan?plans[f.plan]:undefined;
  const router=routers[f.replace?'new':f.router];
  const equipment=selected&&router?{...router,cableCeiling:ceiling(selected,router),verified:Boolean(router.wan),wifiNote:'Реальная скорость Wi-Fi зависит от устройства, расстояния и помех.'}:null;
  const technical=state.mode==='business'||coverage==='check_required';
  const ready=missing.length===0;
  return {missing,ready,coverage,offers,selectedPlan:selected??null,equipment,technicalCheckRequired:technical,
    next:missing[0]??'review',reply:nextQuestion(missing[0],state,coverage)};
}
function nextQuestion(next,state,coverage){
  const questions={
    name:'Как называется компания или площадка?',profile:'Это ресторан, дизайн-студия или другая площадка?',
    companyConfirmed:'Подтвердите компанию и тип площадки в карточке. Можно исправить сведения.',
    address:'Укажите фактический адрес подключения: улицу, дом и при необходимости корпус.',
    addressConfirmed:'Выберите адрес из подсказок или укажите улицу и номер дома.',
    people:'Сколько человек дома будут пользоваться интернетом?',calls:'Бывают ли одновременно несколько видеозвонков?',
    video:'Смотрите фильмы в 4K?',games:'Скачиваете большие игры или другие тяжёлые файлы?',routerModel:'Какая модель роутера? Если неизвестно, напишите «не знаю».',
    area:'Какая площадь помещения в квадратных метрах? Можно загрузить планировку.',zones:'Какие зоны есть в помещении? Например, два зала и кухня.'
  };
  if(next==='first')return state.fields.profile==='restaurant'?'Сколько гостей одновременно подключаются к Wi-Fi в час пик?':'Сколько рабочих мест нужно подключить?';
  if(next==='second')return state.fields.profile==='restaurant'?'Сколько касс и платёжных терминалов используют сеть?':'Сколько человек одновременно отправляют большие файлы?';
  if(next)return questions[next];
  if(coverage==='check_required')return 'Адреса нет в учебной базе. Подготовил запрос на проверку технической возможности.';
  return state.mode==='home'?'Подбор готов. Сравните варианты, проверьте оборудование и подтвердите заявку.':'Бриф готов. Проверьте требования и подтвердите заявку на расчёт специалисту.';
}
export function validateTicket(state,contact){
  const view=evaluate(state);
  if(!view.ready)throw new ServiceError('Сначала заполните обязательные сведения и подтвердите адрес.',422);
  const clean=cleanFields(contact);
  if(!clean.contactName||!clean.contact||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.contact)||(/^\+?[\d\s()\-]{10,24}$/.test(clean.contact)&&clean.contact.replace(/\D/g,'').length>=10&&clean.contact.replace(/\D/g,'').length<=15)))throw new ServiceError('Укажите имя и корректный телефон или email.',422);
  return {...clean,contact:clean.contact,contactName:clean.contactName};
}
export function specialistBrief(state){
  const f=state.fields,v=evaluate(state);
  const requirements=state.mode==='home'?
    Object.entries({people:'Пользователей',calls:'Одновременные созвоны',video:'Фильмы в 4K',games:'Большие загрузки'}).filter(([key])=>f[key]!==undefined).map(([key,label])=>label+': '+(typeof f[key]==='boolean'?(f[key]?'да':'нет'):f[key])):
    [f.profile==='restaurant'?'Отделить гостевой Wi-Fi от касс и рабочих систем.':'Проверить исходящую скорость и проводные подключения рабочих мест.',
      'Нагрузка: '+f.first+' / '+f.second,'Площадь: '+f.area+' м²','Зоны: '+f.zones];
  if(state.mode==='home'&&v.coverage==='check_required')requirements.unshift('Сначала проверить техническую возможность подключения.');
  const openQuestions=[];
  if(v.technicalCheckRequired)openQuestions.push('Подтвердить техническую возможность и стоимость подключения по адресу.');
  if(state.mode==='business')openQuestions.push('Проверить требования к резервному каналу и размещению точек Wi-Fi.');
  if(state.mode==='home'&&v.equipment&&!v.equipment.verified)openQuestions.push('Уточнить модель и ревизию роутера.');
  return {subject:state.mode==='home'?'Подключение домашнего интернета':'Расчёт подключения бизнеса',
    address:f.address,company:f.name?{...state.company,name:f.name,inn:f.inn,profile:f.profile}:null,
    requirements,plan:v.selectedPlan,equipment:v.equipment,replaceRouter:f.replace===true,
    coverage:v.coverage,openQuestions,sources:state.sources,educationalData:true};
}
export const catalog={addresses,plans,routers};
