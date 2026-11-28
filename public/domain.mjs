export const homeGreeting = 'Привет! Я помогу тебе подобрать тариф. Начнём?\n\nДля начала напиши улицу и номер дома.';
export const businessGreeting = 'Привет! Подберу интернет для бизнеса. Введите ИНН компании из 10 цифр — я найду её реквизиты и покажу их для проверки.';
export const businessLoad = {
  restaurant:{first:'Гостей в Wi-Fi в час пик',second:'Касс и терминалов'},
  studio:{first:'Рабочих мест',second:'Одновременных отправок больших файлов'},
  other:{first:'Рабочих мест',second:'Гостей в Wi-Fi в час пик'}
};
export const businessProfiles = {restaurant:'Ресторан или кафе',studio:'Дизайн-студия',other:'Другая площадка'};
export const applicationFollowup = 'Могу ещё чем-нибудь помочь?';

export function answerFromCard(text,{plan,equipment}={}) {
  const question=text.trim().toLowerCase().replace(/[.!?]+$/,'');
  if(/^(спасибо(?: большое)?|благодарю|нет(?:,? спасибо)?|всё понятно)$/.test(question))return 'Пожалуйста! Если появится вопрос, я рядом.';
  if(plan&&/^(?:сколько стоит(?: тариф| подключение)?|какая цена(?: тарифа)?|какая абонентская плата)$/.test(question)){
    return 'По условиям демо тариф «'+plan.name+'» стоит '+plan.price+' ₽ в месяц'+(plan.months?' первые '+plan.months+' мес., затем '+plan.after+' ₽ в месяц.':'.');
  }
  if(equipment&&/подойд[её]т ли (?:мой )?роутер|какую скорость (?:даст|поддерживает) (?:мой )?роутер/.test(question)){
    return equipment.cableCeiling==null?'Характеристики роутера нужно уточнить по модели или наклейке.':
      'По характеристикам портов у '+equipment.name+' скорость по кабелю — до '+equipment.cableCeiling+' Мбит/с. Скорость Wi‑Fi зависит от устройства, расстояния и помех.';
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
  '7800000002':{name:'Студия «Сетка»',profile:'studio',demo:true,okved:'74.10'},
  '7800000010':{name:'Ресторан «Маяк»',profile:'restaurant',demo:true,okved:'56.10'}
};
