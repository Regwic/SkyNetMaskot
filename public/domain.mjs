export const homeGreeting = 'Привет! Я помогу тебе подобрать тариф. Начнём?\n\nДля начала напиши улицу и номер дома.';
export const businessGreeting = 'Привет! Подберу интернет для бизнеса. Введите ИНН компании из 10 цифр — я найду её реквизиты и покажу их для проверки.';
export const numberLimits={people:[1,30],first:[0,10000],second:[0,10000],area:[1,100000]};
export const businessLoad = {
  restaurant:{first:'Гостей в Wi-Fi в час пик',second:'Касс и терминалов'},
  studio:{first:'Рабочих мест',second:'Одновременных отправок больших файлов'},
  other:{first:'Рабочих мест',second:'Гостей в Wi-Fi в час пик'}
};
export const businessProfiles = {restaurant:'Ресторан или кафе',studio:'Дизайн-студия',other:'Другая площадка'};
export const applicationFollowup = 'Могу ещё чем-нибудь помочь?';
export const ticketRefreshKey = 'luch-ticket-refresh';
export const ticketAccessPrefix = 'luch-ticket-access-';
export const ticketReferenceInput = id => 'public request '+id;

export const visitWindows={
  morning:['09:00','12:00'],midday:['12:00','15:00'],afternoon:['15:00','18:00'],evening:['18:00','21:00']
};
const visitTimeZone='Europe/Moscow';
const visitClock=new Intl.DateTimeFormat('sv-SE',{
  timeZone:visitTimeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const visitCalendar=new Intl.DateTimeFormat('ru-RU',{
  timeZone:visitTimeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'
});

function visitLocalTime(now){
  const part=Object.fromEntries(visitClock.formatToParts(now).map(({type,value})=>[type,value]));
  return {date:part.year+'-'+part.month+'-'+part.day,time:part.hour+':'+part.minute};
}

export function visitToday(now=new Date()){
  return visitLocalTime(now).date;
}

export function normalizeVisit(value,now=new Date()){
  const date=value?.date;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return {error:'Выберите день визита.'};
  const day=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==date)return {error:'Выберите действительную дату.'};
  const {date:today,time:currentTime}=visitLocalTime(now);
  if(date<today)return {error:'Выберите сегодня или более поздний день.'};
  let start,end;
  if(value.slot==='exact'){
    if(typeof value.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time))return {error:'Укажите удобное время.'};
    start=value.time;
  }else{
    if(typeof value.slot!=='string'||!Object.hasOwn(visitWindows,value.slot))return {error:'Выберите удобное время.'};
    [start,end]=visitWindows[value.slot];
  }
  if(date===today&&start<=currentTime)return {error:'На сегодня выберите время, которое ещё не наступило.'};
  return {visit:{date,start,...(end?{end}:{}),timeZone:visitTimeZone}};
}

export function formatVisit(visit){
  return visitCalendar.format(new Date(visit.date+'T12:00:00Z'))+' · '+visit.start+
    (visit.end?'–'+visit.end:'')+' (МСК)';
}

export function answerFromCard(text,{plan,equipment}={}) {
  const question=text.trim().toLowerCase().replace(/[.!?]+$/,'');
  if(/^(спасибо(?: большое)?|благодарю|нет(?:,? спасибо)?|всё понятно)$/.test(question))return 'Пожалуйста! Если появится вопрос, я рядом.';
  if(plan&&/^(?:сколько стоит подключение|какая стоимость подключения)$/.test(question)){
    return 'Стоимость подключения уточнит специалист. В карточке указана ежемесячная плата за тариф.';
  }
  if(plan&&/^(?:сколько стоит(?: тариф)?|какая цена(?: тарифа)?|какая абонентская плата|сколько (?:будет стоить тариф|буду платить|платить|стоит тариф) (?:после (?:акции|скидки)|через (?:четыре|4) месяца))$/.test(question)){
    return 'Тариф «'+plan.name+'» стоит '+plan.price+' ₽ в месяц'+(plan.months?' первые '+plan.months+' мес., затем '+plan.after+' ₽ в месяц.':'.');
  }
  if(equipment&&/подойд[её]т ли (?:мой )?роутер|какую скорость (?:даст|поддерживает) (?:мой )?роутер/.test(question)){
    return equipment.cableCeiling==null?'Характеристики роутера нужно уточнить по модели или наклейке.':
      'По характеристикам портов у '+equipment.name+' скорость по кабелю — до '+equipment.cableCeiling+' Мбит/с.';
  }
  return null;
}

export const plans = {
  basic: {name:'Базовый', speed:100, price:700},
  promo: {name:'Старт 100', speed:100, price:325, months:3, after:700},
  fast: {name:'Семейный', speed:500, price:850},
  giga: {name:'Гигабит', speed:1000, price:1100}
};
export const addresses = [
  {name:'ул. Репищева, 20', key:'репищева 20', plans:['basic','fast']},
  {name:'пр. Медиков, 3', key:'медиков 3', plans:['basic','fast','giga']},
  {name:'ул. Профессора Попова, 5', key:'профессора попова 5', plans:['promo','fast']}
];
export const routers = {
  old: {name:'TP-Link TL-WR841N', wan:100, lan:100, wifi:'Wi-Fi 4, 2,4 ГГц'},
  new: {name:'Cudy WR3000', wan:1000, lan:1000, wifi:'Wi-Fi 6, 2,4 и 5 ГГц', price:3500},
  unknown: {name:'Модель не подтверждена'}
};
function addressKey(value) {
  return value.toLowerCase().replace(/ё/g,'е')
    .replace(/(?:^|[\s,.])(?:санкт[ -]петербург|спб|улица|проспект|пр-кт|пр-т|ул|пр|дом|д)(?=[\s,.]|$)/g,' ')
    .replace(/[,.]/g,' ').replace(/\s+/g,' ').trim();
}
export function findAddress(value) {
  return addresses.find(a=>a.key===addressKey(value));
}
export function demoHome(value) {
  if(!value?.trim())return undefined;
  return findAddress(value)??{name:value,plans:['basic','fast','giga']};
}
export function suggestAddresses(value) {
  const key=addressKey(value);
  if(key.length<2)return [];
  const words=key.split(' ');
  return addresses.filter(address=>words.every(word=>address.key.split(' ').some(part=>part.startsWith(word))))
    .map(address=>address.name);
}
export function hasHouseNumber(value) {
  const key=addressKey(value);
  return /\p{L}/u.test(key)&&/\s\d+[а-я]?(?:[кcс]\d+|[/-]\d+)?(?=\s|$)/iu.test(key);
}
export function recommend(address,{people=1,calls=false,video=false,games=false}) {
  if (!address) return [];
  const need = games ? (people>=4 && calls ? 1000 : 500) : (people>=4 && calls && video ? 500 : 100);
  const available = [...address.plans].sort((a,b)=>plans[a].speed-plans[b].speed || (plans[a].after??plans[a].price)-(plans[b].after??plans[b].price));
  const primary=available.find(id=>plans[id].speed>=need)??available.at(-1);
  const other=available.filter(id=>id!==primary).sort((a,b)=>Math.abs(plans[a].speed-need)-Math.abs(plans[b].speed-need))[0];
  return [primary,other].filter(Boolean);
}
export function ceiling(plan, router, wireless = false) {
  if (!router.wan) return null;
  return Math.min(plan.speed, router.wan, wireless ? Infinity : router.lan);
}
export function parseInn(value) {
  if(typeof value!=='string')return '';
  return value.trim().replace(/^инн[\s:№-]*/iu,'').replace(/[\s-]/g,'');
}
export function validInn(value) {
  if (!/^\d{10}$/.test(value)) return false;
  const weights=[2,4,10,3,5,9,4,6,8];
  return weights.reduce((sum,weight,i)=>sum+weight*Number(value[i]),0)%11%10===Number(value[9]);
}

export const demoCompanies={
  '7800000002':{name:'Студия «Сетка»',profile:'studio',activity:'Дизайн-студия',demo:true,okved:'74.10'},
  '7800000010':{name:'Ресторан «Маяк»',profile:'restaurant',activity:'Ресторан',demo:true,okved:'56.10'}
};

export function selectionReply(state,fields){
    const f={...state.fields,...fields};
    const sector=state.view.business?.sector;
    if(fields.companyConfirmed)return 'Подтверждаю компанию: '+(f.name??f.inn)+(sector?' · '+sector:'');
    const labels={inn:'ИНН',name:'Компания',address:'Адрес',people:'Человек дома',calls:'Одновременные видеозвонки',video:'Фильмы в 4K',games:'Загрузка больших игр',routerModel:'Роутер',
      ...businessLoad[f.profile],...state.view.business,sector:'Сфера деятельности',area:'Площадь',zones:'Зоны помещения'};
    return Object.entries(fields).map(([key,value])=>{
      if(key==='companyConfirmed'&&!value)return 'Уточнить компанию или сферу деятельности';
      if(key==='plan')return 'Выбираю тариф «'+plans[value].name+'» · '+plans[value].speed+' Мбит/с';
      if(key==='replace')return value?'Добавить роутер '+routers.new.name:'Оставить свой роутер';
      if(!labels[key])return '';
      const text=typeof value==='boolean'?(value?'Да':'Нет'):String(value);
      return labels[key]+': '+text+(key==='area'?' м²':'');
    }).filter(Boolean).join('\n');
  }

export const money=value=>value.toLocaleString('ru-RU')+' ₽';

export function priceBreakdown(plan,replace=false){
  if(!plan)return null;
  const equipment=replace?routers.new.price:0;
  const months=Math.min(plan.months??0,12);
  const monthly=plan.after??plan.price;
  const service=plan.price*months+monthly*(12-months);
  return {first:plan.price+equipment,equipment,service,year:service+equipment,monthly};
}
