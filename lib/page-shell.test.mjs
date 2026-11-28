import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('opening the mobile keyboard leaves the embedded chat geometry alone',async()=>{
  const source=await readFile(new URL('../public/page-shell.js',import.meta.url),'utf8');
  const resize={},visualEvents={},styles={};
  const frame={};
  const root={clientWidth:390,style:{setProperty:(key,value)=>{styles[key]=value;}}};
  const document={querySelectorAll:()=>[],getElementById:()=>frame,documentElement:root};
  const visualViewport={height:800,addEventListener:(name,run)=>{visualEvents[name]=run;}};
  runInNewContext(source,{document,matchMedia:()=>({matches:true}),window:{visualViewport,
    addEventListener:(name,run)=>{resize[name]=run;}}});
  assert.deepEqual(styles,{'--luch-page-width':'390px'});
  visualViewport.height=430;
  visualEvents.resize?.();
  resize.resize();
  assert.deepEqual(styles,{'--luch-page-width':'390px'});
  assert.deepEqual(frame,{});
  root.clientWidth=380;
  resize.resize();
  assert.equal(styles['--luch-page-width'],'380px');
});
