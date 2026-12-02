import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const port=Number(process.env.PORT??8765);
if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Invalid PORT');
// Only app assets, generated core JS and the bundled draft profile and its small derived reference dataset are served. No arbitrary repository files.
const assets=new Map([['/','web/index.html'],['/web/','web/index.html'],['/web/index.html','web/index.html'],['/web/app.js','web/app.js'],['/web/style.css','web/style.css'],['/profiles/drafts/genesis.json','profiles/drafts/genesis.json'],['/profiles/drafts/genesis-references.json','profiles/drafts/genesis-references.json']]);
// Redirect root to the canonical location so relative imports work.
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8'};
const server=createServer(async(req,res)=>{const url=new URL(req.url,'http://127.0.0.1');const pathname=url.pathname;res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'}).end();return;}if(pathname==='/'){res.writeHead(302,{Location:'/web/'}).end();return;}const file=assets.get(pathname)??(/^\/dist\/core\/[a-z-]+\.js$/.test(pathname)?pathname.slice(1):undefined);if(!file){res.writeHead(404).end('Not found');return;}try{const bytes=await readFile(path.join(root,file));res.writeHead(200,{'Content-Type':types[path.extname(file)]});res.end(req.method==='HEAD'?undefined:bytes);}catch{res.writeHead(404).end('Not found; run npm run build first.');}});
server.listen(port,'127.0.0.1',()=>console.log(`ASTAGS local workbench: http://127.0.0.1:${server.address().port}/`));
