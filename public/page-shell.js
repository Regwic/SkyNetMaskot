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
}

const frame=document.getElementById('luch-frame');
const mobile=matchMedia('(max-width:1023px)');
function updatePageWidth(){
 const root=document.documentElement;
 root.style.setProperty('--luch-page-width',root.clientWidth+'px');
}
window.addEventListener('resize',updatePageWidth);
updatePageWidth();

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
