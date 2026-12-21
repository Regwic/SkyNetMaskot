const notice = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Понятно');
if (notice) {
  const banner = notice.parentElement.parentElement;
  banner.classList.add('luch-cookie');
  if (sessionStorage.getItem('skynet-cookie-dismissed')) banner.hidden = true;
  notice.addEventListener('click', () => {
    banner.hidden = true;
    banner.style.display = 'none';
    sessionStorage.setItem('skynet-cookie-dismissed', '1');
  });
  if (banner.hidden) banner.style.display = 'none';
  const measureNotice=()=>document.documentElement.style.setProperty('--cookie-space',banner.offsetHeight+'px');
  measureNotice();
  new ResizeObserver(measureNotice).observe(banner);
}

const frame=document.getElementById('luch-frame');
const mobile=matchMedia('(max-width:1023px)');
function updatePageWidth(){
 const root=document.documentElement;
 root.style.setProperty('--luch-page-width',root.clientWidth+'px');
}
window.addEventListener('resize',updatePageWidth);
updatePageWidth();

// The top-level viewport sees the keyboard, while the embedded chat owns the focused field.
const viewport=window.visualViewport;
if(frame&&viewport){
 let chatDocument,edit,keyboardOpen=false,restoreFrame;
 const textInput=element=>element?.matches('textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=tel],[type=url],[type=number],[type=password])');

 function beginEditing(event){
  if(!mobile.matches||!textInput(event.target)||edit)return;
  cancelAnimationFrame(restoreFrame);
  edit={height:viewport.height,scrollY:window.scrollY,width:document.documentElement.clientWidth};
 }

 function closeKeyboard(restore){
  const previous=edit;
  edit=undefined;
  if(!keyboardOpen)return;
  keyboardOpen=false;
  frame.classList.remove('luch-keyboard');
  frame.style.removeProperty('--luch-keyboard-top');
  frame.style.removeProperty('--luch-keyboard-height');
  frame.parentElement.style.minHeight=previous.minHeight;
  chatDocument.documentElement.classList.remove('luch-keyboard');
  if(restore)restoreFrame=requestAnimationFrame(()=>{
   window.scrollTo({top:previous.scrollY,behavior:'instant'});
  });
 }

 function syncKeyboard(){
  if(!edit)return;
  if(!mobile.matches||Math.abs(viewport.scale-1)>.02||edit.width!==document.documentElement.clientWidth){
   closeKeyboard(false);return;
  }
  const field=chatDocument.activeElement;
  const focused=textInput(field);
  const shrink=edit.height-viewport.height;
  const threshold=Math.min(120,edit.height*.23);
  if(shrink<(keyboardOpen?threshold*.7:threshold)){
   if(keyboardOpen||!focused)closeKeyboard(keyboardOpen);
   return;
  }
  if(!keyboardOpen){
   if(!focused){closeKeyboard(false);return;}
   edit.minHeight=frame.parentElement.style.minHeight;
   frame.parentElement.style.minHeight=frame.offsetHeight+'px';
   keyboardOpen=true;
   frame.classList.add('luch-keyboard');
   chatDocument.documentElement.classList.add('luch-keyboard');
  }
  frame.style.setProperty('--luch-keyboard-top',viewport.offsetTop+'px');
  frame.style.setProperty('--luch-keyboard-height',viewport.height+'px');
  // Review and contact fields can sit below longer cards. Scroll only inside the chat.
  const scroller=focused&&field.closest('.chat-scroll');
  if(scroller&&!scroller.classList.contains('with-docked-input')){
   const bounds=scroller.getBoundingClientRect(),input=field.getBoundingClientRect();
   if(input.bottom>bounds.bottom-8)scroller.scrollTop+=input.bottom-bounds.bottom+8;
   else if(input.top<bounds.top+8)scroller.scrollTop+=input.top-bounds.top-8;
  }
 }

 function observeChat(){
  if(frame.contentDocument===chatDocument)return;
  closeKeyboard(false);
  chatDocument=frame.contentDocument;
  chatDocument?.addEventListener('pointerdown',beginEditing,true);
  chatDocument?.addEventListener('pointercancel',syncKeyboard);
  chatDocument?.addEventListener('focusin',event=>{
   beginEditing(event);syncKeyboard();
  });
  chatDocument?.addEventListener('focusout',()=>requestAnimationFrame(syncKeyboard));
 }
 frame.addEventListener('load',observeChat);
 if(frame.contentDocument?.readyState==='complete')observeChat();
 viewport.addEventListener('resize',syncKeyboard);
 viewport.addEventListener('scroll',syncKeyboard);
 window.addEventListener('resize',syncKeyboard);
 mobile.addEventListener('change',syncKeyboard);
 window.addEventListener('pointerdown',()=>cancelAnimationFrame(restoreFrame),true);
}

// The saved page has no Vue runtime: make its existing mobile navigation usable.
const menuButton=[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='меню');
if(menuButton){
 const header=menuButton.closest('nav'),menu=header.nextElementSibling;
 header.classList.add('luch-mobile-header');menu.classList.add('luch-menu');menu.id='mobile-menu';
 menu.setAttribute('role','dialog');menu.setAttribute('aria-label','Навигация по сайту');menu.setAttribute('aria-modal','true');
 menuButton.setAttribute('aria-controls',menu.id);menuButton.setAttribute('aria-expanded','false');
 const close=document.createElement('button');close.type='button';close.textContent='Закрыть меню';close.className='luch-menu-close';menu.prepend(close);
 const setMenu=open=>{
  menu.style.display=open?'block':'none';menuButton.setAttribute('aria-expanded',String(open));
  document.body.classList.toggle('luch-overlay',open);
  header.inert=open;frame.inert=open;
  if(open)close.focus();else menuButton.focus();
 };
 menuButton.onclick=()=>setMenu(true);close.onclick=()=>setMenu(false);
 mobile.addEventListener('change',event=>{if(!event.matches&&menu.style.display==='block')setMenu(false);});
 menu.addEventListener('keydown',event=>{
  if(event.key==='Escape')setMenu(false);
  if(event.key==='Tab'){
   const controls=[...menu.querySelectorAll('a[href],button')].filter(el=>el.offsetParent!==null),first=controls[0],last=controls.at(-1);
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
 });
 const destinations={'О компании':'https://skynet.ru/o-kompanii/','Для квартиры':'https://skynet.ru/','Для частного дома':'https://skynet.ru/internet-v-chastnyj-dom/','Для бизнеса':'https://skynet.ru/biznes/'};
 for(const button of menu.querySelectorAll('button')){
  const url=destinations[button.textContent.trim()];
  if(url)button.onclick=()=>location.assign(url);
 }
}
