import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('mobile viewport follows keyboard height, ignores foreign messages and allows closing with keyboard open',async()=>{
 const source=await readFile(new URL('../public/page-shell.js',import.meta.url),'utf8');
 const events={},viewportEvents={},styles={},messages=[];
 const classes=()=>{const values=new Set();return {contains:x=>values.has(x),toggle(x,on){if(on)values.add(x);else values.delete(x);}};};
 const frame={classList:classes(),addEventListener(){},offsetHeight:650,parentElement:{style:{minHeight:''}},contentWindow:{postMessage:data=>messages.push(data)}};
 const document={querySelectorAll:()=>[],getElementById:()=>frame,documentElement:{style:{setProperty:(key,value)=>{styles[key]=value;}}},body:{classList:classes()}};
 const visualViewport={height:800,width:390,offsetTop:0,offsetLeft:0,scale:1,addEventListener:(name,run)=>{viewportEvents[name]=run;}};
 const mobile={matches:true};
 const context={document,location:{origin:'https://demo.example'},innerHeight:800,innerWidth:390,matchMedia:()=>mobile,window:{visualViewport,addEventListener:(name,run)=>{events[name]=run;}}};
 runInNewContext(source,context);
 const send=(data,extra={})=>events.message({origin:context.location.origin,source:frame.contentWindow,data:{type:'luch:viewport',...data},...extra});
 send({expanded:true},{origin:'https://foreign.example'});send({expanded:true},{source:{}});
 assert.equal(frame.classList.contains('luch-fullscreen'),false);
 send({editing:true});visualViewport.height=450;visualViewport.offsetTop=12;viewportEvents.resize();
 assert.equal(frame.classList.contains('luch-fullscreen'),true);
 assert.equal(styles['--luch-viewport-height'],'450px');assert.equal(styles['--luch-viewport-top'],'12px');
 assert.equal(frame.parentElement.style.minHeight,'650px');assert.equal(messages.at(-1).expanded,true);
 send({expanded:false});assert.equal(frame.classList.contains('luch-fullscreen'),false);
 assert.equal(frame.parentElement.style.minHeight,'');assert.equal(document.body.classList.contains('luch-overlay'),false);
 send({expanded:true});mobile.matches=false;events.resize();
 assert.equal(frame.classList.contains('luch-fullscreen'),false);assert.equal(messages.at(-1).expanded,false);
});
