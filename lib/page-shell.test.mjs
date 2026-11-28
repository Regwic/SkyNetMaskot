import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const pageShell=await readFile(new URL('../public/page-shell.js',import.meta.url),'utf8');

function mobilePage(){
  function element(props={}){
    const events={},classes=new Set();
    return Object.assign({
      classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),has:name=>classes.has(name)},
      addEventListener(name,run){events[name]=run;},
      fire(name,event={}){events[name]?.(event);}
    }, props);
  }
  const root=element({clientWidth:390,style:{setProperty(){}}});
  const chatDocument=element({readyState:'complete',documentElement:element(),activeElement:null});
  const variables=new Map();
  const frame=element({contentDocument:chatDocument,offsetHeight:620,parentElement:{style:{minHeight:'12px'}},
    style:{setProperty:(name,value)=>variables.set(name,value),removeProperty:name=>variables.delete(name)}});
  const document={querySelectorAll:()=>[],getElementById:()=>frame,documentElement:root};
  const visualViewport=element({height:770,offsetTop:0,scale:1});
  const mobile=element({matches:true});
  const scrolls=[];
  const window=element({visualViewport,scrollY:26,scrollTo:({top,behavior})=>scrolls.push([top,behavior])});
  const animationFrames=new Map();
  let nextFrame=0;
  runInNewContext(pageShell,{
    document,window,matchMedia:()=>mobile,
    requestAnimationFrame:run=>{animationFrames.set(++nextFrame,run);return nextFrame;},
    cancelAnimationFrame:id=>animationFrames.delete(id)
  });
  const textField={matches:()=>true,closest:()=>null};
  const focus=()=>{
    chatDocument.fire('pointerdown',{target:textField});
    chatDocument.activeElement=textField;
    chatDocument.fire('focusin',{target:textField});
  };
  const resize=(height,offsetTop=0)=>{
    Object.assign(visualViewport,{height,offsetTop});
    visualViewport.fire('resize');
  };
  const flush=()=>{
    for(const [id,run] of animationFrames){
      animationFrames.delete(id);run();
    }
  };
  return {chatDocument,frame,variables,focus,resize,flush,window,visualViewport,scrolls};
}

test('the mobile chat fits above the keyboard and restores the scroll position even if the field stays focused',()=>{
  const page=mobilePage();
  page.focus();
  // iOS may scroll the page first and report the keyboard on the following resize.
  page.window.scrollY=235;
  page.resize(380,48);
  assert.equal(page.frame.classList.has('luch-keyboard'),true);
  assert.equal(page.chatDocument.documentElement.classList.has('luch-keyboard'),true);
  assert.equal(page.frame.parentElement.style.minHeight,'620px');
  assert.equal(page.variables.get('--luch-keyboard-height'),'380px');
  assert.equal(page.variables.get('--luch-keyboard-top'),'48px');
  page.visualViewport.offsetTop=16;
  page.visualViewport.fire('scroll');
  assert.equal(page.variables.get('--luch-keyboard-top'),'16px');
  assert.deepEqual(page.scrolls,[]);
  page.resize(738);
  page.flush();
  assert.equal(page.frame.classList.has('luch-keyboard'),false);
  assert.equal(page.chatDocument.documentElement.classList.has('luch-keyboard'),false);
  assert.equal(page.frame.parentElement.style.minHeight,'12px');
  assert.equal(page.variables.size,0);
  assert.deepEqual(page.scrolls,[[26,'instant']]);
  assert.ok(page.chatDocument.activeElement);
});

test('browser toolbar changes and zoom do not trigger keyboard layout',()=>{
  const page=mobilePage();
  page.resize(420);
  assert.equal(page.frame.classList.has('luch-keyboard'),false);
  page.resize(770);
  page.focus();
  page.resize(714);
  assert.equal(page.frame.classList.has('luch-keyboard'),false);
  page.visualViewport.scale=1.4;
  page.resize(510);
  page.flush();
  assert.equal(page.frame.classList.has('luch-keyboard'),false);
  assert.deepEqual(page.scrolls,[]);
});
