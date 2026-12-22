import {selectionReply,priceBreakdown,money,plans,routers,ceiling,findAddress,suggestAddresses,hasHouseNumber,homeGreeting,businessGreeting,businessLoad,numberLimits,parseInn,validInn,visitToday,visitWindows,normalizeVisit,formatVisit,ticketRefreshKey,ticketAccessPrefix} from './domain.mjs';
import {lookupRouter,assessRouter} from './router-check.mjs';
import {appendRouterPhoto,prepareRouterPhoto} from './router-photo.mjs';

export function applicationCard(parent,node,{key,title,address,status}){
  const article=node('article'),header=node('header');
  article.className='application';article.dataset.application=key;
  if(key.endsWith('-review')||key==='compare'||key==='home-form')article.className+=' application-review';
  if(key.endsWith('-done')||key.endsWith('-draft'))article.className+=' application-receipt';
  header.className='application-head';
  const heading=node('h2',title);heading.id='application-title';
  article.setAttribute('aria-labelledby',heading.id);
  header.append(heading);
  if(address)header.append(node('p',address));
  if(status){
    const badge=node('span',status);badge.className='application-status';header.append(badge);
  }
  article.append(header);parent.append(article);
  return article;
}

export function tariffMetrics(parent,plan,{node,row}){
  const metrics=row(parent,'tariff-metrics');
  const speed=row(metrics,'tariff-speed'),price=row(metrics,'tariff-price');
  speed.append(node('strong',String(plan.speed)),node('span','Мбит/с'));
  price.append(node('strong',String(plan.price)),node('span','₽/мес.'));
  if(plan.months){
    const renewal=node('p','Первые '+plan.months+' мес., далее '+plan.after+' ₽/мес.');
    renewal.className='tariff-renewal';metrics.append(renewal);
  }
}

export function tariffOptions(parent,offers,router,{node,row,button,choose}){
  const list=row(parent,'tariff-list');
  list.setAttribute('role','group');
  list.setAttribute('aria-label','Выбор тарифа');
  for(const offer of offers){
    const option=node('article');
    option.className='tariff-offer';
    const header=row(option,'tariff-heading');
    header.append(node('h3',offer.name));
    if(offer.months){
      const promo=node('span','Акция');promo.className='tariff-promo';header.append(promo);
    }
    tariffMetrics(option,offer,{node,row});
    const limit=ceiling(offer,router);
    const details=node('ul');details.className='tariff-details';
    const internet=node('li','Интернет '+offer.speed+' Мбит/с');
    internet.className='tariff-internet';
    const equipment=node('li',limit===null?'Скорость по кабелю уточним по модели роутера.':
      limit<offer.speed?'С вашим роутером — до '+limit+' Мбит/с по кабелю.':'Роутер поддерживает скорость тарифа по кабелю.');
    equipment.className='tariff-router';
    details.append(internet,equipment);option.append(details);
    option.append(button('Выбрать '+offer.name,()=>choose(offer.id),'primary'));
    list.append(option);
  }
}

export function visitControls(section,draft,{node,row,input,button,save}){
  const hint=node('p','Укажите удобное время по Москве. Менеджер свяжется с вами, чтобы подтвердить визит.');
  hint.className='visit-hint';
  section.append(hint);
  const fields=row(section,'fields application-contact-fields visit-fields');
  const [dateLabel,date]=input('День визита',draft.date,'date');
  date.min=visitToday();
  const day=row(fields,'visit-date');
  day.append(dateLabel);
  day.append(button('Завтра',()=>{
    date.value=visitToday(new Date(Date.now()+86_400_000));
    date.oninput();
  }));
  const timeLabel=node('label','Удобное время'),slot=node('select');
  const windows=[];
  for(const [value,label] of [
    ['','Выберите интервал'],
    ...Object.entries(visitWindows).map(([id,range])=>[id,range.join('–')]),
    ['exact','Указать точное время']
  ]){
    const option=node('option',label);option.value=value;slot.append(option);
    if(Object.hasOwn(visitWindows,value))windows.push(option);
  }
  slot.value=draft.slot??'';
  timeLabel.append(slot);
  const [exactLabel,exact]=input('Точное время',draft.time,'time');
  exactLabel.hidden=slot.value!=='exact';
  fields.append(timeLabel,exactLabel);
  const error=node('p');error.className='application-error';error.hidden=true;
  error.id='visit-error';error.setAttribute('role','alert');section.append(error);
  const refreshWindows=()=>{
    for(const option of windows){
      option.disabled=date.value===date.min&&Boolean(normalizeVisit({date:date.value,slot:option.value}).error);
    }
  };
  refreshWindows();
  const saveVisit=()=>{
    refreshWindows();
    if(windows.some(option=>option.value===slot.value&&option.disabled))slot.value='';
    Object.assign(draft,{date:date.value,slot:slot.value,time:exact.value});
    exactLabel.hidden=slot.value!=='exact';
    error.hidden=true;
    for(const field of [date,slot,exact]){
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
    save();
  };
  date.oninput=slot.onchange=exact.oninput=saveVisit;
  return ()=>{
    const result=normalizeVisit(draft);
    if(result.error){
      error.textContent=result.error;error.hidden=false;
      const field=date.value&&date.value>=date.min?(slot.value==='exact'?exact:slot):date;
      field.setAttribute('aria-invalid','true');
      field.setAttribute('aria-describedby',error.id);
      field.focus?.();
      return null;
    }
    return draft;
  };
}

export async function createLiveFlow({get,current,save,say,node,button,row,card,input,check,action,render,scrollChat}){
  const base=(window.LUCH_API_BASE||'').replace(/\/$/,'');
  let generation=0;
  let cancelAddressLookup=()=>{};
  const controllers=new Set();
  function cancel(){generation++;cancelAddressLookup();for(const controller of controllers)controller.abort();controllers.clear();}
  async function request(path,data){
    const started=generation,controller=new AbortController();controllers.add(controller);
    try{
      let response;
      try{
        response=await fetch(base+'/api/'+path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(path==='config'?10000:45000)])});
      }catch(error){
        if(controller.signal.aborted||started!==generation)throw new DOMException('Диалог очищен','AbortError');
        throw new Error('Сервер временно недоступен. Данные сохранены в диалоге, повторите действие.');
      }
      if(started!==generation)throw new DOMException('Диалог очищен','AbortError');
      let result;
      try{result=await response.json();}catch(error){
        if(started!==generation)throw new DOMException('Диалог очищен','AbortError');
        throw new Error('Некорректный ответ сервера');
      }
      if(started!==generation)throw new DOMException('Диалог очищен','AbortError');
      if(!response.ok){const error=new Error(result.error||'Не удалось выполнить запрос');error.status=response.status;throw error;}
      return result;
    }finally{controllers.delete(controller);}
  }
  if(window.LUCH_STATIC&&!base)return null;
  const config=await request('config');
  if(config?.backend===false)return null;
  if(!config?.backend)throw new Error('Не удалось получить настройки чата.');
  function credentials(){const s=current().live;return {sessionId:s.sessionId,sessionToken:s.sessionToken,revision:s.revision};}
  function apply(result,{message=true,preserveRequest=false}={}){
    const s=current();s.live={...s.live,...result};
    if(!preserveRequest)s.ticketRequestId=undefined;
    if(message&&result.reply)say(result.reply);
    if(result.warning)say(result.warning,'error');
    save();
  }
  async function ensure(mode){
    const s=current();if(s.live){
      try{
        const response=await request('session/read',credentials());
        const last=s.messages.at(-1);
        const legacyAddressPrompt=response.view.next==='addressConfirmed'&&last?.[1]==='Проверьте адрес в карточке и подтвердите точку подключения.';
        const legacyCoveragePrompt=s.live.view?.coverage==='check_required'&&response.view.coverage==='available'&&
          last?.[1]==='Адреса нет в учебной базе. Подготовил запрос на проверку технической возможности.';
        const legacyRouterPrompt=response.view.next==='routerModel'&&last?.[1]==='Какая модель роутера? Если неизвестно, напишите «не знаю».';
        if(last?.[0]==='bot'&&(legacyAddressPrompt||legacyRouterPrompt||(!s.live.ticket&&legacyCoveragePrompt))){
          last[1]=response.view.reply;
        }
        if(response.mode==='business'&&response.view.next==='inn'&&s.messages.length===1&&last?.[0]==='bot')last[1]=businessGreeting;
        apply(response,{message:false,preserveRequest:true});return;
      }
      catch(error){if(error.status!==404)throw error;}
    }
    const result=await request('session',{mode});
    s.live=result;s.messages=[['bot',mode==='home'?homeGreeting:businessGreeting]];
    delete s.applicationMessages;delete s.ticketConsent;delete s.briefPreview;
    delete s.innDraft;delete s.editingInn;delete s.companyNameDraft;
    delete s.editingPlan;delete s.editingAnswers;delete s.editingRouter;
    save();
  }
  async function update(fields){
    const answer=selectionReply(current().live,fields);
    if(answer){say(answer,'user');save();}
    try{
      const result=await request('session/update',{...credentials(),fields});
      delete current().ticketConsent;delete current().ticketError;
      apply(result);
    }
    catch(error){if(error.status===409){apply(await request('session/read',credentials()),{message:false});}throw error;}
  }
  async function submit(text){
    const state=current().live;
    const preserveRequest=state.view.ready;
    say(text,'user');
    try{apply(await request('chat',{...credentials(),text,ticketId:state.ticket?.id}),{preserveRequest});}
    catch(error){if(error.status===409)apply(await request('session/read',credentials()),{message:false,preserveRequest});throw error;}
  }
  function fieldControl(p,key,label,value,type='text'){
    const [wrap,field]=input(label,value??'',type);p.append(wrap);return field;
  }
  function addressControl(controls,state){
    const group=row(controls,'address-field');
    const list=node('div');
    list.id='address-suggestions';list.className='address-suggestions';list.hidden=true;
    list.setAttribute('role','listbox');list.setAttribute('aria-label','Подходящие адреса');
    group.append(list);
    const field=fieldControl(group,'address','Улица, дом, корпус',current().addressDraft??state.fields.address);
    field.maxLength=240;field.autocomplete='off';field.spellcheck=false;field.enterKeyHint='go';
    field.setAttribute('role','combobox');field.setAttribute('aria-autocomplete','list');
    field.setAttribute('aria-controls',list.id);field.setAttribute('aria-expanded','false');
    const error=node('small','Укажите улицу и номер дома.');
    error.className='address-error';error.hidden=true;error.id='address-error';
    error.setAttribute('role','alert');
    const hint=node('small','Начните вводить название улицы.');
    hint.className='address-hint';hint.id='address-hint';hint.setAttribute('role','status');
    group.append(hint,error);
    field.setAttribute('aria-describedby',hint.id+' '+error.id);
    let matches=[],streets=[],active=-1,timer,controller;
    cancelAddressLookup=()=>{clearTimeout(timer);controller?.abort();};
    function show(values,streetMatches=[]){
      matches=values;streets=streetMatches;active=-1;list.replaceChildren();
      list.hidden=!values.length;field.setAttribute('aria-expanded',String(!list.hidden));
      field.removeAttribute('aria-activedescendant');
      values.forEach((value,index)=>{
        const option=button(value,()=>select(value));
        option.id='address-option-'+index;option.tabIndex=-1;
        option.setAttribute('role','option');option.setAttribute('aria-selected','false');
        option.onpointerdown=event=>event.preventDefault();
        list.append(option);
      });
      if(values.length){
        const top=group.closest('.chat-scroll')?.getBoundingClientRect().top??0;
        list.style.maxHeight=Math.max(48,Math.min(184,group.getBoundingClientRect().top-top-8))+'px';
      }
    }
    function select(value){
      if(!streets.includes(value))return accept(value);
      cancelAddressLookup();
      field.value=value+', ';
      current().addressDraft=field.value;
      error.hidden=true;field.removeAttribute('aria-invalid');
      hint.textContent='Укажите номер дома.';
      show([]);
      field.focus({preventScroll:true});
      field.setSelectionRange(field.value.length,field.value.length);
    }
    function accept(value){
      const address=findAddress(value)?.name??value.trim();
      if(!hasHouseNumber(address)){
        hint.textContent='';
        error.hidden=false;field.setAttribute('aria-invalid','true');return;
      }
      cancelAddressLookup();show([]);
      return action(async()=>{
        await update({address,addressConfirmed:true});
        delete current().addressDraft;save();
      },'Проверяю адрес');
    }
    field.oninput=()=>{
      error.hidden=true;field.removeAttribute('aria-invalid');
      const query=field.value.trim();
      current().addressDraft=field.value;
      cancelAddressLookup();
      const local=suggestAddresses(query);
      show(local);
      hint.textContent=local.length?'Выберите вариант или введите адрес целиком.':'Начните вводить название улицы.';
      if(!config.addressLookup||query.length<3||findAddress(query))return;
      hint.textContent=local.length?hint.textContent:'Ищу адрес…';
      timer=setTimeout(async()=>{
        const pending=new AbortController();controller=pending;
        try{
          const response=await fetch(base+'/api/address-suggestions',{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({query}),signal:AbortSignal.any([pending.signal,AbortSignal.timeout(3000)])
          });
          if(!response.ok)throw new Error('Address lookup failed');
          const result=await response.json();
          if(!pending.signal.aborted&&field.isConnected&&field.value.trim()===query&&Array.isArray(result.addresses)){
            const merged=new Set([...local,...result.addresses.map(value=>findAddress(value)?.name??value)]);
            const streetMatches=Array.isArray(result.streets)?result.streets:[];
            const results=[...merged].slice(0,5);
            if(streetMatches.length&&results.length){
              results.splice(4);
              results.push(streetMatches[0]);
            }else if(streetMatches.length)results.push(...streetMatches.slice(0,5));
            show(results,streetMatches);
            hint.textContent=results.length?'Выберите вариант или введите адрес целиком.':'Введите адрес целиком.';
          }
        }catch{
          if(!pending.signal.aborted&&field.isConnected)hint.textContent='Можно ввести адрес целиком.';
        }
      },350);
    };
    field.onkeydown=event=>{
      if(event.isComposing)return;
      if(event.key==='Escape'){cancelAddressLookup();show([]);return;}
      if(event.key==='Enter'){
        event.preventDefault();
        if(active>=0)select(matches[active]);else accept(field.value);
        return;
      }
      if(!matches.length||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      active=active<0?(event.key==='ArrowDown'?0:matches.length-1)
        :(active+matches.length+(event.key==='ArrowDown'?1:-1))%matches.length;
      Array.from(list.children).forEach((option,index)=>option.setAttribute('aria-selected',String(index===active)));
      const selected=list.children[active];
      field.setAttribute('aria-activedescendant',selected.id);
      if(selected.offsetTop<list.scrollTop)list.scrollTop=selected.offsetTop;
      else if(selected.offsetTop+selected.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=selected.offsetTop+selected.offsetHeight-list.clientHeight;
    };
    group.onfocusout=event=>{
      if(event.relatedTarget&&!group.contains(event.relatedTarget)){cancelAddressLookup();show([]);}
    };
    controls.append(button('Продолжить',()=>accept(field.value),'primary'));
  }
  function applicationSection(parent,title){
    const section=node('section');section.className='application-section';
    if(title)section.append(node('h3',title));
    parent.append(section);return section;
  }
  function innControl(p,state){
    const s=current(),controls=row(p,'fields');
    const field=fieldControl(controls,'inn','ИНН компании',s.innDraft??state.fields.inn);
    field.inputMode='numeric';field.maxLength=30;field.autocomplete='off';field.enterKeyHint='search';
    const error=node('small','Введите действительный ИНН юрлица из 10 цифр.');
    error.className='address-error';error.hidden=true;error.id='inn-error';error.setAttribute('role','alert');
    field.setAttribute('aria-describedby',error.id);
    controls.append(error);
    field.oninput=()=>{s.innDraft=field.value;error.hidden=true;field.removeAttribute('aria-invalid');};
    const find=button('Найти компанию',()=>{
      const inn=parseInn(field.value);
      if(!validInn(inn)){error.hidden=false;field.setAttribute('aria-invalid','true');return;}
      return action(async()=>{
        await update({inn});delete s.innDraft;delete s.editingInn;save();
      },'Ищу компанию по ИНН');
    },'primary');
    field.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();find.click();}};
    controls.append(find);
  }
  function companyCard(p,state){
    const f=state.fields,company=state.company,found=Boolean(company?.name&&!company.manual);
    const assessment=state.view.business??{};
    const application=applicationCard(p,node,{key:'business-company',title:'Проверьте компанию',
      address:company?.name});
    const details=applicationSection(application);
    const statuses={ACTIVE:'Действующая',LIQUIDATING:'В процессе ликвидации',LIQUIDATED:'Ликвидирована',BANKRUPT:'Банкротство',REORGANIZING:'В процессе реорганизации'};
    const date=company?.registrationDate?new Date(company.registrationDate+'T00:00:00Z'):null;
    const activity=[company?.okved,company?.activity].filter(Boolean).join(' · ');
    const facts=node('dl');facts.className='company-facts';
    for(const [label,value] of [
      ['ИНН',f.inn],['ОГРН',company?.ogrn],['КПП',company?.kpp],['Статус',statuses[company?.status]],
      ['Дата регистрации',date&&Number.isFinite(date.getTime())?date.toLocaleDateString('ru-RU',{timeZone:'UTC'}):null],
      ['Регион',company?.region],['Правовая форма',company?.legalForm],['Основной ОКВЭД',activity],
      ['Полное наименование',company?.fullName!==company?.name?company?.fullName:null],['Юридический адрес',company?.registered]
    ]){
      if(!value)continue;
      const fact=node('div');fact.append(node('dt',label),node('dd',value));facts.append(fact);
    }
    details.append(facts);
    if(company?.manual){
      details.append(node('p',company.lookupStatus==='not_found'?'Компания с таким ИНН не найдена. Проверьте номер или укажите название вручную.':
        'Справочник не ответил. Можно повторить поиск или указать название вручную.'));
    }
    const sources={dadata:['DaData','https://dadata.ru/api/find-party/'],kontragentpro:['KontragentPro','https://kontragentpro.ru/developers']};
    const source=sources[company?.source];
    if(source){
      const link=node('a','Источник: '+source[0]);link.href=source[1];link.target='_blank';link.rel='noopener noreferrer';details.append(link);
    }
    if(company?.extractDate){
      details.append(node('p','Реестр временно недоступен. Проверьте данные из выписки ФНС от '+company.extractDate.split('-').reverse().join('.')+'.'));
    }
    if(company?.activitySource==='fns_bfo'){
      const link=node('a',source?'Источник ОКВЭД: ГИР БО ФНС':'Источник: ГИР БО ФНС');
      link.href='https://bo.nalog.gov.ru/'+(company.activitySourceId?'organizations-card/'+company.activitySourceId:'');
      link.target='_blank';link.rel='noopener noreferrer';details.append(node('br'),link);
    }
    const controls=row(applicationSection(application,'Сфера деятельности'),'fields');
    const name=found?null:fieldControl(controls,'name','Название компании',f.name);
    controls.append(node('strong',assessment.sector??'Сфера пока не определена'));
    if(assessment.source==='ai')controls.append(node('small',['Предварительный вывод Арни',assessment.basis].filter(Boolean).join(' · ')));
    if(assessment.recommendation)controls.append(node('p',assessment.recommendation));
    const error=node('small','Укажите название компании.');error.className='address-error';error.hidden=true;error.setAttribute('role','alert');controls.append(error);
    if(name)name.oninput=()=>{current().companyNameDraft=name.value;error.hidden=true;};
    if(name)name.value=current().companyNameDraft??name.value;
    const correction=node('details');
    correction.append(node('summary','Уточнить сферу'));
    const edit=row(correction,'fields');
    const description=fieldControl(edit,'sector','Чем занимается площадка',f.sector);
    description.maxLength=140;
    correction.append(button('Обновить вывод',()=>{
      const confirmedName=(name?.value??company?.name??'').trim();
      if(!confirmedName){error.hidden=false;name?.focus();return;}
      const sector=description.value.trim();
      if(!sector){description.focus();return;}
      return action(()=>update({name:confirmedName,sector}),'Уточняю сферу и вопросы по подключению');
    }));
    controls.append(correction);
    controls.append(button(found||f.name?'Подтвердить компанию':'Подготовить данные',()=>{
      const confirmedName=found?company.name:name.value.trim();
      if(!confirmedName){error.hidden=false;return;}
      return action(async()=>{
        await update({name:confirmedName,companyConfirmed:confirmedName===f.name});delete current().companyNameDraft;save();
      },confirmedName===f.name?'Подтверждаю компанию':'Определяю сферу деятельности');
    },'primary'));
    const alternatives=row(controls,'choices');
    alternatives.append(button('Изменить ИНН',()=>{
      current().editingInn=true;delete current().companyNameDraft;render();scrollChat(true);
    }));
    if(company?.extractDate||company?.lookupStatus==='unavailable')alternatives.append(button('Повторить поиск',()=>action(()=>update({inn:f.inn}),'Ищу компанию по ИНН')));
    else if(found&&config.llmConfigured&&assessment.source!=='ai'&&!f.sector)alternatives.append(button('Повторить анализ',()=>action(()=>update({inn:f.inn}),'Определяю сферу деятельности')));
  }
  function totals(application,plan,cost){
    const summary=applicationSection(application,'Стоимость');
    const figures=row(summary,'cost-grid');
    for(const [label,value] of [['Первый месяц',cost.first],['Первый год',cost.year]]){
      const metric=row(figures,'cost-figure');
      metric.append(node('span',label),node('strong',money(value)));
    }
    const schedule=plan.months?plan.months+' мес. × '+money(plan.price)+' + '+(12-plan.months)+' мес. × '+money(plan.after):'12 мес. × '+money(plan.price);
    summary.append(node('p',schedule+(cost.equipment?' + '+money(cost.equipment)+' за роутер разово':' · свой роутер')));
    summary.append(node('small','Возможную плату за монтаж уточнит менеджер. В расчёт она не входит.'));
  }
  function editAnswers(p,state){
    const f=state.fields,home=state.mode==='home';
    const application=applicationCard(p,node,{key:'edit-answers',title:'Изменить ответы'});
    const form=applicationSection(application);
    const grid=row(form,'fields application-contact-fields');
    const inputs={};
    const add=(key,label,type='text')=>{
      const field=fieldControl(grid,key,label,f[key],type);
      inputs[key]=field;
      if(type==='number'){
        [field.min,field.max]=numberLimits[key];field.step=key==='area'?'any':'1';
      }
      return field;
    };
    add('address','Адрес подключения').maxLength=240;
    if(home){
      add('people','Человек дома','number');
      for(const [key,label] of [['calls','Одновременные видеозвонки'],['video','Фильмы в 4K'],['games','Большие загрузки']]){
        const wrap=node('label',label),select=node('select');
        for(const value of ['Да','Нет'])select.append(node('option',value));
        select.value=f[key]?'Да':'Нет';wrap.append(select);grid.append(wrap);inputs[key]=select;
      }
    }else{
      const load=state.view.business;
      add('first',load.first,'number');add('second',load.second,'number');
      add('area','Площадь, м²','number');add('zones','Зоны помещения').maxLength=500;
      form.append(button('Изменить компанию или сферу',()=>action(async()=>{
        await update({companyConfirmed:false});delete current().editingAnswers;
      })));
    }
    if(home)form.append(node('small','Если изменятся адрес или нагрузка, подберу тарифы заново. Контакты и время визита сохранятся.'));
    const error=node('p');error.className='application-error';error.setAttribute('role','alert');form.append(error);
    const close=()=>{delete current().editingAnswers;render();};
    const actions=row(form,'choices');
    actions.append(button('Сохранить ответы',()=>{
      const changes={};
      for(const [key,field] of Object.entries(inputs)){
        const raw=field.value.trim(),bounds=numberLimits[key];
        const value=bounds?Number(raw):typeof f[key]==='boolean'?raw==='Да':raw;
        let message;
        if(!raw)message='Заполните поле.';
        if(key==='address'&&!hasHouseNumber(raw))message='Укажите улицу и номер дома.';
        if(bounds&&(!Number.isFinite(value)||value<bounds[0]||value>bounds[1]||(key!=='area'&&!Number.isInteger(value)))){
          message='Введите '+(key==='area'?'':'целое ')+'число от '+bounds[0]+' до '+bounds[1]+'.';
        }
        if(message){error.textContent=message;field.focus();return;}
        if(value!==f[key])changes[key]=value;
      }
      if(!Object.keys(changes).length)return close();
      if(changes.address)changes.addressConfirmed=true;
      return action(async()=>{await update(changes);delete current().editingAnswers;},'Обновляю подбор');
    },'primary'),button('Отмена',close));
  }
  function changeAnswers(){
    return button('Изменить ответы',()=>{current().editingAnswers=true;render();});
  }
  function review(p,state){
    const f=state.fields,v=state.view;
    const application=applicationCard(p,node,{key:state.mode+'-review',title:'Проверьте заявку',
      address:f.address});
    application.children[0].append(changeAnswers());
    if(state.mode==='home'&&v.offers.length){
      const plan=v.selectedPlan;
      const tariff=applicationSection(application);
      const heading=row(tariff,'application-tariff-heading');
      heading.append(node('h3',plan.name),button('Изменить тариф',()=>{
        current().editingPlan=true;render();scrollChat(true);
      }));
      tariffMetrics(tariff,plan,{node,row});
      const assessment=v.routerCheck??assessRouter(plan,lookupRouter(f.routerModel,f.router),[]);
      const equipment=applicationSection(application,'Роутер');
      const cards=row(equipment,'cards application-equipment');
      for(const replace of [false,true]){
        if(replace&&assessment.recommendation!=='replace'&&!f.replace)continue;
        const router=replace?routers.new:assessment.own;
        const limit=ceiling(plan,router);
        const selected=Boolean(f.replace)===replace;
        const label=replace?'Заменить роутер':'Оставить свой роутер';
        const choose=button(selected?'Выбрано':label,()=>action(()=>update({replace})));
        choose.className='application-option';choose.setAttribute('aria-pressed',String(selected));
        const choice=card(router.name,
          node('p',limit===null?assessment.message:'До '+limit+' Мбит/с по кабелю'),
          node('p',replace?'+ '+router.price+' ₽ за оборудование':'Без доплаты за оборудование'));
        if(limit!==null){const meter=node('meter');meter.max=plan.speed;meter.value=limit;meter.setAttribute('aria-label','Предел по кабелю');choice.append(meter);}
        choice.append(choose);
        if(router.source){
          const source=node('a',router.sourceLabel);source.href=router.source;source.target='_blank';source.rel='noopener noreferrer';choice.append(source);
        }
        if(!replace)choice.append(button('Уточнить модель',()=>{
          current().editingRouter=true;render();scrollChat(true);
        }));
        cards.append(choice);
      }
    }
    if(state.mode==='business'){
      const workplace=applicationSection(application,f.name);
      const load=v.business??businessLoad[f.profile]??businessLoad.other;
      if(load.sector)workplace.append(node('p',load.sector));
      workplace.append(node('p',f.area+' м² · '+f.zones),node('p',load.first+': '+f.first+' · '+load.second.toLowerCase()+': '+f.second));
      workplace.append(node('p',load.recommendation??{
        restaurant:'Специалист проверит разделение гостевого Wi-Fi и рабочих систем.',
        studio:'Специалист уточнит исходящую скорость и подключение рабочих станций.',
        other:'Специалист рассчитает нагрузку рабочих мест и гостевого Wi-Fi.'
      }[f.profile??'other']));
      if(v.technicalCheckRequired)workplace.append(node('small','Специалист проверит техническую возможность и стоимость по адресу.'));
    }
    if(v.selectedPlan)totals(application,v.selectedPlan,priceBreakdown(v.selectedPlan,f.replace));
    const visit=state.mode==='home'&&v.selectedPlan
      ? visitControls(applicationSection(application,'Когда удобно принять мастера?'),current().visitDraft??={},{node,row,input,button,save})
      : null;
    const preview=applicationSection(application);
    const cached=current().briefPreview;
    if(cached?.revision===state.revision&&cached.sessionId===state.sessionId){
      const {summary,recommendation,question,summarySource}=cached.analysis;
      preview.append(node('h3','Сводка для менеджера'),
        node('small',summarySource==='template'?'По вашим ответам':'Подготовлено ИИ · проверьте детали'),
        node('p',summary),node('p',recommendation),node('p','Вопрос для звонка: '+question));
    }else{
      preview.append(button('Показать сводку для менеджера',()=>action(async()=>{
        const result=await request('session/brief',credentials());
        state.revision=result.revision;
        current().briefPreview={...result,sessionId:state.sessionId};
        save();
      },'Готовлю сводку по вашим ответам')));
    }
    const contacts=applicationSection(application,'Контакты');
    const fields=row(contacts,'fields application-contact-fields');
    const name=fieldControl(fields,'contactName','Как к вам обращаться',current().contactName);
    const contact=fieldControl(fields,'contact','Телефон или email',current().contact);
    name.autocomplete='name';
    name.oninput=()=>{current().contactName=name.value;save();};
    contact.oninput=()=>{current().contact=contact.value;save();};
    const [consentWrap,consent]=check('Подтверждаю данные и передачу заявки и переписки специалисту',current().ticketConsent);
    consent.onchange=()=>{current().ticketConsent=consent.checked;};contacts.append(consentWrap);
    if(current().ticketError){
      const error=node('p',current().ticketError);error.className='application-error';error.setAttribute('role','alert');contacts.append(error);
    }
    contacts.append(button('Передать специалисту',()=>{
      const agreed=consent.checked;
      const preferredVisit=agreed&&visit?visit():null;
      if(agreed&&visit&&!preferredVisit)return;
      return action(async()=>{
        const s=current();
        delete s.ticketError;
        try{
          if(!agreed)throw new Error('Подтвердите данные и передачу заявки.');
          s.ticketRequestId??=crypto.randomUUID();save();
          const result=await request('ticket',{...credentials(),requestId:s.ticketRequestId,consent:true,
            contact:{contactName:s.contactName,contact:s.contact},visit:preferredVisit});
          s.live.ticket=result.ticket;s.live.publicId=result.publicId;save();
          try{
            const {sessionId,sessionToken}=s.live;
            window.localStorage?.setItem(ticketAccessPrefix+result.publicId,JSON.stringify({sessionId,sessionToken,ticketId:result.ticket.id}));
            window.localStorage?.setItem(ticketRefreshKey,crypto.randomUUID());
          }catch{}
          say('Заявка поступила в очередь оператора.');
        }catch(error){
          if(error.name==='AbortError')throw error;
          s.ticketError=error.message;
        }
      },'Составляю заявку специалисту');
    },'primary'));
  }
  function routerControl(controls,state){
    const s=current(),field=fieldControl(controls,'routerModel','Модель роутера или «не знаю»',s.routerModelDraft??state.fields.routerModel);
    field.enterKeyHint='go';field.maxLength=120;
    field.oninput=()=>{s.routerModelDraft=field.value;};
    const verify=button('Продолжить',()=>action(async()=>{
      const model=field.value.trim();
      if(!model)throw new Error('Укажите модель или напишите «не знаю».');
      await update({routerModel:model});
      delete s.routerModelDraft;delete s.editingRouter;save();
    },'Проверяю модель и скорость роутера'),'primary');
    field.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();verify.click();}};
    controls.append(verify);
    appendRouterPhoto(controls,{node,button,action,say,
      beforePhoto:()=>{s.routerModelDraft=field.value;},
      onModel:model=>{
        s.routerModelDraft=model;
        say('На наклейке: '+model+'. Проверьте модель и нажмите «Продолжить».');
      }
    });
  }
  function renderPanel(p){
    cancelAddressLookup();
    const state=current().live;
    if(!state)return;
    const f=state.fields,v=state.view;
    p.dataset.step=state.ticket?'done':v.next;
    if(state.ticket){
      const ticket=state.ticket;
      const delivered=ticket.delivery?.status==='delivered';
      const application=applicationCard(p,node,{key:state.mode+'-done',title:'Заявка сохранена',
        address:ticket.brief.address,status:delivered?'Передана специалисту':'В очереди'});
      const receipt=applicationSection(application);
      const reference=row(receipt,'application-reference');
      reference.append(node('span','Номер заявки'),node('strong',state.publicId??ticket.id));
      if(ticket.brief.plan){
        const plan=ticket.brief.plan;
        const tariff=applicationSection(application,plan.name);
        tariffMetrics(tariff,plan,{node,row});
        if(ticket.brief.cost)totals(application,plan,ticket.brief.cost);
      }
      if(ticket.brief.visit){
        const visit=applicationSection(application,'Удобное время визита');
        visit.append(node('p',formatVisit(ticket.brief.visit)),node('small','Менеджер подтвердит время визита.'));
      }
      const name=ticket.brief.company?.name??ticket.brief.equipment?.name;
      if(name){
        const details=applicationSection(application,ticket.brief.company?'Компания':'Роутер');
        details.append(node('p',name));
        if(ticket.brief.company?.sector)details.append(node('small',ticket.brief.company.sector));
        const limit=ticket.brief.equipment?.cableCeiling;
        if(limit!=null)details.append(node('small','До '+limit+' Мбит/с по кабелю'));
      }
      if(ticket.summary){
        const details=applicationSection(application,'Детали заявки');
        const summary=node('p',ticket.summary);summary.className='application-summary';details.append(summary);
      }
      const footer=row(application,'application-section application-receipt-footer');
      if(state.publicId){
        const link=node('a','Открыть заявку в очереди');
        link.href='/specialist.html#'+state.publicId;link.target='_blank';link.rel='noopener';footer.append(link);
      }
      footer.append(button('Новый подбор',()=>action(async()=>{delete current().live;await ensure(state.mode);render();}),'primary'));
      return;
    }
    if((v.ready||v.next==='plan')&&current().editingAnswers){editAnswers(p,state);return;}
    if(v.next==='plan'||(v.ready&&current().editingPlan)){
      p.dataset.step='plan';
      tariffOptions(p,v.offers,lookupRouter(f.routerModel,f.router),{node,row,button,choose:id=>action(async()=>{
        await update({plan:id});delete current().editingPlan;
      },'Собираю карточку заявки')});
      if(!v.ready)p.append(changeAnswers());
      if(v.ready)p.append(button('Вернуться к заявке',()=>{
        delete current().editingPlan;render();
      }));
      return;
    }
    if(v.ready){
      if(current().editingRouter){
        p.dataset.step='routerModel';
        const controls=row(p,'fields');
        routerControl(controls,state);
        controls.append(button('Вернуться к предложению',()=>{
          delete current().editingRouter;delete current().routerModelDraft;save();render();scrollChat(true);
        }));
      }else review(p,state);
      return;
    }

    const next=v.next;
    if(next==='inn'||(next==='companyConfirmed'&&current().editingInn)){
      p.dataset.step='inn';
      innControl(p,state);
      if(next==='companyConfirmed')p.append(button('Вернуться к карточке',()=>{
        delete current().editingInn;delete current().innDraft;save();render();
      }));
      return;
    }
    if(next==='companyConfirmed'){
      companyCard(p,state);return;
    }
    const controls=row(p,'fields');
    if(next==='address'||next==='addressConfirmed'){
      addressControl(controls,state);return;
    }
    if(['calls','video','games'].includes(next)){
      prepareRouterPhoto();
      const options=row(controls,'choices');for(const [label,value] of [['Да',true],['Нет',false]])options.append(button(label,()=>action(()=>update({[next]:value}))));return;
    }
    if(next==='routerModel'){routerControl(controls,state);return;}
    const labels={people:'Человек дома',...businessLoad[f.profile??'other'],...v.business,area:'Площадь, м²',zones:'Зоны помещения'};
    const numeric=Object.hasOwn(numberLimits,next);
    const field=fieldControl(controls,next,labels[next]||next,f[next],numeric?'number':'text');
    field.enterKeyHint='go';
    field.onkeydown=event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();controls.querySelector('button.primary')?.click();}
    };
    if(numeric){
      [field.min,field.max]=numberLimits[next];
      field.step=next==='area'?'any':'1';
      field.inputMode=next==='area'?'decimal':'numeric';
    }
    const error=node('small');error.className='address-error';error.hidden=true;error.setAttribute('role','alert');
    field.oninput=()=>{error.hidden=true;field.removeAttribute('aria-invalid');};
    controls.append(button('Продолжить',()=>{
      const raw=String(field.value).trim();
      const value=numeric?Number(raw):raw;
      const [min,max]=numberLimits[next]??[];
      if(!raw||(numeric&&(!Number.isFinite(value)||value<min||value>max||(next!=='area'&&!Number.isInteger(value))))){
        error.textContent=numeric?'Введите '+(next==='area'?'':'целое ')+'число от '+min+' до '+max+'.':'Заполните поле.';
        error.hidden=false;field.setAttribute('aria-invalid','true');field.focus?.();return;
      }
      return action(()=>update({[next]:value}));
    },'primary'),error);
    if(['area','zones'].includes(next)&&config.visionConfigured){
      const [wrap,file]=input('Или загрузите планировку PNG/JPEG','','file');file.accept='image/png,image/jpeg';controls.append(wrap);
      file.onchange=()=>{
        const upload=file.files[0];if(!upload)return;
        return action(async()=>{
          if(upload.size>2_500_000||!['image/png','image/jpeg'].includes(upload.type))throw new Error('Выберите PNG/JPEG до 2,5 МБ.');
          const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(upload);});
          if(state!==current().live)return;
          const result=await request('vision',{...credentials(),image});
          current().planSuggestion=result;save();say('Проверьте распознанные площадь и зоны в карточке.');
        },'Читаю планировку');
      };
      const suggestion=current().planSuggestion;
      if(suggestion){
        const area=fieldControl(controls,'area','Подтвердите площадь',suggestion.area,'number'),zones=fieldControl(controls,'zones','Подтвердите зоны',suggestion.zones.join(', '));
        controls.append(button('Применить данные плана',()=>action(async()=>{await update({area:Number(area.value),zones:zones.value});delete current().planSuggestion;})));
      }
    }
  }
  return {config,ensure,submit,renderPanel,cancel};
}
