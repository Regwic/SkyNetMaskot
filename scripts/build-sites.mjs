import {cp,copyFile,mkdir,writeFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await cp('public','dist',{recursive:true});
await copyFile('scripts/sites-transport.mjs','dist/transport.mjs');

const backend=process.env.SITE_API_BASE_URL||'';
if(backend&&!/^https?:\/\//.test(backend))throw new Error('SITE_API_BASE_URL must be an absolute HTTP URL');
await writeFile('dist/runtime-config.js','window.LUCH_API_BASE = '+JSON.stringify(backend)+';\n');
