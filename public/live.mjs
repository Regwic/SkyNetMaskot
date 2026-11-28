import {plans,routers,ceiling,findAddress,suggestAddresses,hasHouseNumber,homeGreeting} from './domain.mjs';
import {lookupRouter,assessRouter} from './router-check.mjs';
import {appendRouterPhoto} from './router-photo.mjs';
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
        apply(response,{message:false});return;
      }
      catch(error){if(error.status!==404)throw error;}
    }
    const result=await request('session',{mode});
    s.live=result;s.messages=[['bot',mode==='home'?homeGreeting:result.view.reply]];save();
  }
  function selectionReply(fields){
    const f={...current().live.fields,...fields};
    const profiles={restaurant:'Ресторан или кафе',studio:'Дизайн-студия',other:'Другая площадка'};
    if(fields.companyConfirmed)return 'Подтверждаю компанию: '+f.name+' · '+profiles[f.profile];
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
        option.onpointerdown=event=>{if(event.pointerType==='mouse')event.preventDefault();};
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
  function review(p,state){
    const f=state.fields,v=state.view;
    p.append(node('h3','Проверьте заявку'),node('p',f.address),node('p',state.mode==='business'?f.name:'Домашний интернет'));
    if(state.mode==='home'&&v.offers.length){
      const choices=row(p,'choices');
      for(const offer of v.offers)choices.append(button(offer.name+' · '+offer.speed+' Мбит/с',()=>action(()=>update({plan:offer.id})) ,offer.id===f.plan?'primary':''));
      const plan=v.selectedPlan;
      p.append(node('p',plan.price+' ₽/мес.'+(plan.months?' первые '+plan.months+' мес., затем '+plan.after+' ₽/мес.':'')),node('small','Тарифы и доступность показаны в режиме демонстрации.'));
      const assessment=v.routerCheck??assessRouter(plan,lookupRouter(f.routerModel,f.router),[]);
      const cards=row(p,'cards');
      for(const replace of [false,true]){
        if(replace&&assessment.recommendation!=='replace'&&!f.replace)continue;
        const router=replace?routers.new:assessment.own;
        const limit=ceiling(plan,router);
        const choice=card(replace?'Заменить роутер':'Оставить свой',node('p',router.name),
          node('p',replace?'Порты поддерживают скорость тарифа.':assessment.message),
          node('p',replace?'+ '+router.price+' ₽ за оборудование':'Без доплаты за оборудование'),
          button(Boolean(f.replace)===replace?'Выбрано':'Выбрать',()=>action(()=>update({replace})),Boolean(f.replace)===replace?'primary':''));
        if(router.source){
          const source=node('a',router.sourceLabel);source.href=router.source;source.target='_blank';source.rel='noopener noreferrer';choice.append(source);
        }
        if(!replace)choice.append(button('Уточнить модель',()=>{
          current().editingRouter=true;render();scrollChat(true);
        }));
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
      p.append(node('h3','Заявка сохранена'),node('p','Номер '+ticket.id),node('p',ticket.brief.address),
        node('p',ticket.summary),node('small',ticket.delivery.status==='delivered'?'Передана во внешнюю систему специалиста.':'В очереди специалиста. Статус внешней передачи доступен в кабинете.'));
      p.append(button('Новый подбор',()=>action(async()=>{delete current().live;await ensure(state.mode);render();})));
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

    const controls=row(p,'fields');
    const next=v.next;
    if(next==='companyConfirmed'){
      if(state.company?.registered)p.append(node('small','Адрес регистрации: '+state.company.registered+'. Укажите фактическую точку подключения отдельно.'));
      const name=fieldControl(controls,'name','Компания',f.name),profileWrap=node('label','Площадка'),profile=node('select');
      for(const [value,label] of [['restaurant','Ресторан или кафе'],['studio','Дизайн-студия'],['other','Другая площадка']]){const option=node('option',label);option.value=value;profile.append(option);}
      profile.value=f.profile||'other';profileWrap.append(profile);controls.append(profileWrap);
      controls.append(button('Подтвердить компанию',()=>action(()=>update({name:name.value,profile:profile.value,companyConfirmed:true})), 'primary'));return;
    }
    if(next==='address'||next==='addressConfirmed'){
      addressControl(controls,state);return;
    }
    if(['calls','video','games'].includes(next)){
      const options=row(controls,'choices');for(const [label,value] of [['Да',true],['Нет',false]])options.append(button(label,()=>action(()=>update({[next]:value}))));return;
    }
    if(next==='profile'){
      for(const [value,label] of [['restaurant','Ресторан'],['studio','Студия'],['other','Другое']])controls.append(button(label,()=>action(()=>update({profile:value}))));return;
    }
    if(next==='routerModel'){routerControl(controls,state);return;}
    const labels={name:'Название компании или ИНН',people:'Человек дома',first:f.profile==='restaurant'?'Гостей в Wi-Fi в час пик':'Рабочих мест',second:f.profile==='restaurant'?'Касс и терминалов':'Одновременных отправок больших файлов',area:'Площадь, м²',zones:'Зоны помещения'};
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
