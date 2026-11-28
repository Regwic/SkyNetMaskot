// Presentation only: complete replies are saved before their visual reveal starts.
export function revealMessage(bubble,text,{signal,reducedMotion,onProgress=()=>{}}={}){
 bubble.hidden=false;
 if(signal?.aborted||reducedMotion?.matches||!text)return Promise.resolve();
 const document=bubble.ownerDocument;
 const accessible=document.createElement('span');
 accessible.className='sr';accessible.textContent=text;
 const visual=document.createElement('span');
 visual.className='reply-text';visual.setAttribute('aria-hidden','true');
 bubble.replaceChildren(accessible,visual);
 bubble.classList.add('is-typing');
 const characters=Array.from(new Intl.Segmenter('ru',{granularity:'grapheme'}).segment(text),part=>part.segment);
 const duration=Math.min(4800,Math.max(550,characters.length*17));
 return new Promise(resolve=>{
  let frame,started,visible=0,lastUpdate=-Infinity,finished=false;
  function finish(){
   if(finished)return;
   finished=true;cancelAnimationFrame(frame);
   signal?.removeEventListener('abort',finish);
   visual.textContent=text;bubble.classList.remove('is-typing');
   onProgress();resolve();
  }
  function tick(now){
   started??=now;
   if(signal?.aborted||reducedMotion?.matches||now-started>=duration){finish();return;}
   if(now-lastUpdate>=32){
    const count=Math.min(characters.length,Math.floor((now-started)/duration*characters.length));
    if(count>visible){
     const chunk=document.createElement('span');chunk.className='reply-fragment';
     chunk.textContent=characters.slice(visible,count).join('');visual.append(chunk);
     visible=count;onProgress();
    }
    lastUpdate=now;
   }
   frame=requestAnimationFrame(tick);
  }
  signal?.addEventListener('abort',finish,{once:true});
  frame=requestAnimationFrame(tick);
 });
}
