import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {corpusLibrary} from './corpus-library.mjs';
import {corpusCatalogue} from './corpus-catalogue.mjs';
import {editionEvidence} from './edition-evidence.mjs';
import {reviewApi} from './review-api.mjs';
import {reviewJournalPath} from './review-repository.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const port=Number(process.env.PORT??8765);
if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Invalid PORT');
// Fixed catalogue by default; legacy discovery is an explicit local-only opt-in.
const corpusRoot=process.env.ASTAGS_CORPUS_ROOT==='off'?null:path.resolve(process.env.ASTAGS_CORPUS_ROOT||path.join(root,'test-input'));
const catalogue=corpusCatalogue(corpusRoot);
const library=corpusLibrary(process.env.ASTAGS_LOCAL_DISCOVERY==='1'?corpusRoot:null);
// The source collection and operational edition use different historical IDs; bind explicitly.
const evidence=editionEvidence(new Map([['svtg-genesis-1974',{sourceEdition:'gott-genesis-1974',directory:path.join(root,'reference-data/sources/genesis')}]]));
const reviews=reviewApi({corpusRoot,file:reviewJournalPath(),profileFile:path.join(root,'profiles/drafts/genesis.json')});
const assets=new Map([['/','web/index.html'],['/web/','web/index.html'],['/web/index.html','web/index.html'],['/web/app.js','web/app.js'],['/web/annotations.js','web/annotations.js'],['/web/presentation.js','web/presentation.js'],['/web/style.css','web/style.css'],['/web/assets/astags-mark.svg','web/assets/astags-mark.svg'],['/web/assets/astags-mark-mono.svg','web/assets/astags-mark-mono.svg'],['/profiles/drafts/genesis.json','profiles/drafts/genesis.json'],['/profiles/drafts/genesis-references.json','profiles/drafts/genesis-references.json'],['/profiles/drafts/genesis-structural-roles.json','profiles/drafts/genesis-structural-roles.json'],['/profiles/drafts/genesis-availability.json','profiles/drafts/genesis-availability.json']]);
// Redirect root to the canonical location so relative imports work.
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{let url;try{url=new URL(req.url,'http://127.0.0.1');}catch{res.writeHead(400).end('Invalid URL');return;}const pathname=url.pathname;res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");if(req.headers.host!==`127.0.0.1:${server.address().port}`){res.writeHead(403).end('Use the loopback workbench URL');return;}if(await reviews(url,req,res))return;if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'}).end();return;}if(await catalogue(url,req,res)||await library(url,req,res)||await evidence(url,req,res))return;if(pathname==='/'){res.writeHead(302,{Location:'/web/'}).end();return;}const file=assets.get(pathname)??(/^\/dist\/core\/[a-z-]+\.js$/.test(pathname)?pathname.slice(1):undefined);if(!file){res.writeHead(404).end('Not found');return;}try{const bytes=await readFile(path.join(root,file));res.writeHead(200,{'Content-Type':types[path.extname(file)]});res.end(req.method==='HEAD'?undefined:bytes);}catch{res.writeHead(404).end('Not found; run npm run build first.');}});
server.requestTimeout=30000;
server.listen(port,'127.0.0.1',()=>console.log(`ASTAGS local workbench: http://127.0.0.1:${server.address().port}/`));
