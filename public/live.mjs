import {plans,routers} from './domain.mjs';
export async function createLiveFlow({get,current,save,say,node,button,row,card,input,check,action,render,scrollChat}){
  const base=(window.LUCH_API_BASE||'').replace(/\/$/,'');
  let generation=0;
  const controllers=new Set();
  function cancel(){generation++;for(const controller of controllers)controller.abort();controllers.clear();}
  async function request(path,data){
    const started=generation,controller=new AbortController();controllers.add(controller);
    try{
      let response;
      try{
        response=await fetch(base+'/api/'+path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])});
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
  let config;
  try{config=await request('config');if(!config.backend)return null;}catch{return null;}
  function credentials(){const s=current().live;return {sessionId:s.sessionId,sessionToken:s.sessionToken,revision:s.revision};}
  function apply(result,{message=true}={}){
    const s=current();s.live={...s.live,...result};s.ticketRequestId=undefined;
    if(message&&result.reply)say(result.reply);
    if(result.warning)say(result.warning,'error');
    save();
  }
  async function ensure(mode){
    const s=current();if(s.live){
      try{const response=await request('session/read',credentials());apply(response,{message:false});return;}
      catch(error){if(error.status!==404)throw error;}
    }
    const result=await request('session',{mode});s.live=result;s.messages=[['bot',result.view.reply]];save();
  }
  function selectionReply(fields){
    const f={...current().live.fields,...fields};
    const profiles={restaurant:'Ресторан или кафе',studio:'Дизайн-студия',other:'Другая площадка'};
    if(fields.companyConfirmed)return 'Подтверждаю компанию: '+f.name+' · '+profiles[f.profile];
    if(fields.addressConfirmed)return 'Подтверждаю адрес: '+f.address;
    const labels={inn:'ИНН',name:'Компания',address:'Адрес',people:'Человек дома',calls:'Одновременные видеозвонки',video:'Фильмы в 4K',games:'Загрузка больших игр',routerModel:'Роутер',
      first:f.profile==='restaurant'?'Гостей в Wi-Fi в час пик':'Рабочих мест',second:f.profile==='restaurant'?'Касс и терминалов':'Одновременных отправок больших файлов',area:'Площадь',zones:'Зоны помещения'};
    return Object.entries(fields).map(([key,value])=>{
      if(key==='plan')return 'Выбираю тариф «'+plans[value].name+'» · '+plans[value].speed+' Мбит/с';
      if(key==='replace')return value?'Добавить роутер '+routers.new.name:'Оставить свой роутер';
      if(key==='profile')return profiles[value];
      if(!labels[key])return '';
      const text=typeof value==='boolean'?(value?'Да':'Нет'):String(value);
      return labels[key]+': '+text+(key==='area'?' м²':'');
    }).filter(Boolean).join('\n');
  }
  async function update(fields){
    const answer=selectionReply(fields);
    if(answer){say(answer,'user');save();}
    try{apply(await request('session/update',{...credentials(),fields}));}
    catch(error){if(error.status===409){apply(await request('session/read',credentials()),{message:false});}throw error;}
  }
  async function submit(text){
    say(text,'user');
    try{apply(await request('chat',{...credentials(),text}));}
    catch(error){if(error.status===409)apply(await request('session/read',credentials()),{message:false});throw error;}
  }
  function fieldControl(p,key,label,value,type='text'){
    const [wrap,field]=input(label,value??'',type);p.append(wrap);return field;
  }
  function review(p,state){
    const f=state.fields,v=state.view;
    p.append(node('h3','Проверьте заявку'),node('p',f.address),node('p',state.mode==='business'?f.name:'Домашний интернет'));
    if(state.mode==='home'&&v.offers.length){
      const choices=row(p,'choices');
      for(const offer of v.offers)choices.append(button(offer.name+' · '+offer.speed+' Мбит/с',()=>action(()=>update({plan:offer.id})) ,offer.id===f.plan?'primary':''));
      const plan=v.selectedPlan;
      p.append(node('p',plan.price+' ₽/мес.'+(plan.months?' первые '+plan.months+' мес., затем '+plan.after+' ₽/мес.':'')),node('small','Учебные условия. Покрытие и акции проверены по учебной базе.'));
      const cards=row(p,'cards');
      for(const replace of [false,true]){
        const router=routers[replace?'new':f.router];
        if(!router)continue;
        const limit=router.wan?Math.min(plan.speed,router.wan,router.lan):null;
        const choice=card(replace?'Заменить роутер':'Оставить свой',node('p',router.name),
          node('p',limit===null?'Модель нужно уточнить':'По кабелю до '+limit+' Мбит/с по характеристикам портов'),
          node('p',replace?'+ '+router.price+' ₽ за оборудование':'Без доплаты за оборудование'),
          button(Boolean(f.replace)===replace?'Выбрано':'Выбрать',()=>action(()=>update({replace})),Boolean(f.replace)===replace?'primary':''));
        if(limit!==null){const meter=node('meter');meter.max=plan.speed;meter.value=limit;meter.setAttribute('aria-label','Предел по кабелю');choice.append(meter);}
        cards.append(choice);
      }
      p.append(node('small','Скорость Wi-Fi зависит от устройства, расстояния и помех.'));
    }
    if(state.mode==='business'){
      p.append(node('p',f.area+' м² · '+f.zones),node('p',f.profile==='restaurant'?'Гостей: '+f.first+' · касс и терминалов: '+f.second:'Рабочих мест: '+f.first+' · параллельных отправок: '+f.second));
      p.append(node('p',f.profile==='restaurant'?'Специалист проверит разделение гостевого Wi-Fi и рабочих систем.':'Специалист уточнит исходящую скорость и подключение рабочих станций.'));
    }
    if(v.technicalCheckRequired)p.append(node('p','Специалист проверит техническую возможность и стоимость по адресу.'));
    const contacts=row(p,'fields');
    const name=fieldControl(contacts,'contactName','Как к вам обращаться',current().contactName);
    const contact=fieldControl(contacts,'contact','Телефон или email',current().contact);
    name.oninput=()=>{current().contactName=name.value;save();};
    contact.oninput=()=>{current().contact=contact.value;save();};
    const [consentWrap,consent]=check('Подтверждаю данные и передачу заявки специалисту',false);contacts.append(consentWrap);
    contacts.append(button('Передать специалисту',()=>{
      const agreed=consent.checked;
      return action(async()=>{
        if(!agreed)throw new Error('Подтвердите данные и передачу заявки.');
        const s=current();s.ticketRequestId??=crypto.randomUUID();save();
        const result=await request('ticket',{...credentials(),requestId:s.ticketRequestId,consent:true,contact:{contactName:s.contactName,contact:s.contact}});
        s.live.ticket=result.ticket;save();say('Заявка сохранена в очереди специалиста. Номер '+result.ticket.id);
      },'Составляю заявку специалисту');
    },'primary'));
  }
  function renderPanel(p){
    const state=current().live;
    if(!state)return;
    const f=state.fields,v=state.view;
    p.dataset.step=state.ticket?'done':v.next;
    if(state.ticket){
      const ticket=state.ticket;
      p.append(node('h3','Заявка сохранена'),node('p','Номер '+ticket.id),node('p',ticket.brief.address),
        node('p',ticket.summary),node('small',ticket.delivery.status==='delivered'?'Передана во внешнюю систему специалиста.':'В очереди специалиста. Статус внешней передачи доступен в кабинете.'));
      p.append(button('Новый подбор',()=>action(async()=>{delete current().live;await ensure(state.mode);render();})));
      return;
    }
    if(v.ready){review(p,state);return;}

    const controls=row(p,'fields');
    const next=v.next;
    if(next==='companyConfirmed'){
      if(state.company?.registered)p.append(node('small','Адрес регистрации: '+state.company.registered+'. Укажите фактическую точку подключения отдельно.'));
      const name=fieldControl(controls,'name','Компания',f.name),profileWrap=node('label','Площадка'),profile=node('select');
      for(const [value,label] of [['restaurant','Ресторан или кафе'],['studio','Дизайн-студия'],['other','Другая площадка']]){const option=node('option',label);option.value=value;profile.append(option);}
      profile.value=f.profile||'other';profileWrap.append(profile);controls.append(profileWrap);
      controls.append(button('Подтвердить компанию',()=>action(()=>update({name:name.value,profile:profile.value,companyConfirmed:true})), 'primary'));return;
    }
    if(next==='addressConfirmed'){
      const address=fieldControl(controls,'address','Фактический адрес',f.address);
      controls.append(button('Подтвердить адрес',()=>action(()=>update({address:address.value,addressConfirmed:true})),'primary'));return;
    }
    if(['calls','video','games'].includes(next)){
      const options=row(controls,'choices');for(const [label,value] of [['Да',true],['Нет',false]])options.append(button(label,()=>action(()=>update({[next]:value}))));return;
    }
    if(next==='profile'){
      for(const [value,label] of [['restaurant','Ресторан'],['studio','Студия'],['other','Другое']])controls.append(button(label,()=>action(()=>update({profile:value}))));return;
    }
    const labels={name:'Название компании или ИНН',address:'Улица, дом, корпус',people:'Человек дома',first:f.profile==='restaurant'?'Гостей в Wi-Fi в час пик':'Рабочих мест',second:f.profile==='restaurant'?'Касс и терминалов':'Одновременных отправок больших файлов',area:'Площадь, м²',zones:'Зоны помещения',routerModel:'Модель роутера или «не знаю»'};
    const numeric=['people','first','second','area'].includes(next);
    const field=fieldControl(controls,next,labels[next]||next,f[next],numeric?'number':'text');
    field.enterKeyHint='go';
    field.onkeydown=event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();controls.querySelector('button.primary')?.click();}
    };
    controls.append(button('Продолжить',()=>action(async()=>{
      if(next==='name'&&/^\d{10}$/.test(field.value))return submit(field.value);
      const value=numeric?Number(field.value):field.value.trim();
      if(field.value==='')throw new Error('Заполните поле.');
      await update({[next]:value});
    }),'primary'));
    if(next==='address'){
      const disclosure=node('details');disclosure.className='address-examples';
      disclosure.append(node('summary','Примеры учебных адресов'));controls.append(disclosure);
      const examples=row(disclosure,'choices');
      for(const address of ['ул. Репищева, 20','пр. Медиков, 3','ул. Профессора Попова, 5'])examples.append(button(address,()=>action(()=>update({address}))));
    }
    if(['area','zones'].includes(next)&&!config.visionConfigured)controls.append(node('small','Распознавание планировок ещё не настроено. Площадь и зоны можно указать вручную.'));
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
