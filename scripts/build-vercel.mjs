import {cp,mkdir,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});
await mkdir('dist',{recursive:true});
await cp('public','dist',{recursive:true});
// A preview without a configured database keeps only educational drafts in the browser.
await cp('scripts/sites-transport.mjs','dist/transport.mjs');
