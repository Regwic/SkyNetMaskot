import {priceBreakdown,plans} from '../public/domain.mjs';

// Only technical parameters are passed to the summary model. No free text, addresses or contacts.
export function technicalFacts(state,brief){
  const f=state.fields;
  if(state.mode==='business'){
    return {type:'business',profile:f.profile,area:f.area,
      ...(f.profile==='restaurant'?{guests:f.first,terminals:f.second}:
        f.profile==='studio'?{workstations:f.first,uploads:f.second}:
        state.company?.analysis?.proposal?{}:{workstations:f.first,guests:f.second})};
  }
  return {type:'home',people:f.people,videoCalls:f.calls,video4K:f.video,downloads:f.games,
    planMbps:brief.plan.speed,ownRouterMbps:brief.routerCheck.own.cableCeiling,
    replace:brief.replaceRouter,selectedRouterMbps:brief.equipment.cableCeiling};
}

export function prepareCall(state,brief){
  const f=state.fields;
  if(state.mode==='business'){
    const restaurant=f.profile==='restaurant';
    const note=restaurant?'Разделить гостевой Wi-Fi и сеть касс. Уточнить потребность в резервном канале.':
      f.profile==='studio'?'Проверить исходящую скорость для параллельной отправки файлов.':
      'Проверить доступность линии, нагрузку и расположение точек доступа.';
    const question=restaurant?'Какие кассы должны работать при сбое основной линии?':
      f.profile==='studio'?'Какой объём файлов команда отправляет одновременно?':'В каких зонах особенно важна бесперебойная связь?';
    return {summary:brief.requirements.slice(1).join(' · '),recommendation:note,question};
  }
  const check=brief.routerCheck;
  const usage=[f.calls&&'видеозвонки',f.video&&'видео в 4K',f.games&&'загрузка игр'].filter(Boolean);
  return {
    summary:'Пользователей дома — '+f.people+'. '+(usage.length?'Нагрузка — '+usage.join(', ')+'. ':'')+'Выбран тариф «'+brief.plan.name+'».',
    recommendation:brief.replaceRouter?'Клиент выбрал замену роутера. Подтвердить разовую оплату и наличие оборудования.':check.message,
    question:brief.replaceRouter?'Где удобнее установить новый роутер?':check.recommendation==='replace'?
      'Вам важнее сохранить свой роутер или получить полную скорость тарифа?':check.recommendation==='check'?
      'Можете уточнить модель и версию роутера по наклейке?':'В каких комнатах нужен устойчивый сигнал Wi-Fi?'
  };
}

export async function callAnalysis(state,brief,{llm,env,logger,fetcher,oidcToken}){
  const fallback=prepareCall(state,brief);
  const token=env.AI_GATEWAY_API_KEY||(env.VERCEL_ENV==='preview'&&oidcToken);
  const instruction='Помоги менеджеру провайдера подготовиться к звонку. Верни JSON с полями summary (потребность), recommendation (одно действие), question (один вопрос клиенту). По одному короткому предложению на русском. Только по переданным фактам. Не указывай цены, даты и адреса. Не обещай доступность или скорость. Не выдумывай размеры, устройства и потребности. При замене роутера не предлагай его снова.';
  const content=JSON.stringify(technicalFacts(state,brief));
  if(llm.configured||token){
    try{
      let result;
      if(llm.configured)result=await llm.generate(instruction,content,{timeout:16000});
      else{
        const response=await fetcher('https://ai-gateway.vercel.sh/v1/chat/completions',{
          method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({model:'openai/gpt-4.1-mini',response_format:{type:'json_object'},max_tokens:400,
            messages:[{role:'system',content:instruction},{role:'user',content}]}),signal:AbortSignal.timeout(9000)
        });
        if(!response.ok)throw Object.assign(new Error(),{providerStatus:response.status});
        result=JSON.parse((await response.json()).choices[0].message.content);
      }
      const fields=['summary','recommendation','question'];
      if(fields.every(k=>typeof result?.[k]==='string'&&result[k].trim()&&result[k].length<=420&&!/₽|рубл|https?:/i.test(result[k]))){
        return {summary:result.summary,recommendation:result.recommendation,question:result.question,
          summarySource:llm.configured?'yandex_ai_studio':'ai_gateway'};
      }
    }catch(error){logger.warn('Manager brief unavailable',{status:error.providerStatus});}
  }
  return {...fallback,summarySource:'template'};
}

const groups={
  company:['inn','companyConfirmed'],address:['address','addressConfirmed'],
  needs:['people','calls','video','games','first','second','area','zones'],
  router:['routerModel'],plan:['plan'],review:['review']
};
export function stageFor(next){
  return Object.keys(groups).find(key=>groups[key].includes(next))??'review';
}
export async function analytics(store,rows){
  const groups=await store.funnel(Date.now()-30*60_000);
  const totals={started:0,sent:0,idle:0,active:0,stages:{},annual:0,priced:0};
  for(const {stage,outcome,total} of groups){
    totals.started+=total;
    totals[outcome]+=total;
    if(outcome==='idle'&&stage)totals.stages[stage]=(totals.stages[stage]??0)+total;
  }
  for(const row of rows){
    const previous=Object.values(plans).find(plan=>plan.name===row.tariff);
    const annual=row.annual??priceBreakdown(previous,['true',true,1].includes(row.replacement))?.year;
    if(Number.isFinite(annual)){totals.annual+=annual;totals.priced++;}
  }
  return totals;
}
