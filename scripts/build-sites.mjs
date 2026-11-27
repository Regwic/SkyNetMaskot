import {cp,copyFile,mkdir} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await cp('public','dist',{recursive:true});
await copyFile('scripts/sites-transport.mjs','dist/transport.mjs');
