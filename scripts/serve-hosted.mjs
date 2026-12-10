// Separate hosted entry point. Reverse proxy must overwrite the trusted headers;
// never bind this process to a public interface or expose it without TLS.
import {createServer} from 'node:http';
import {isIP} from 'node:net';
import {lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonicalDirectory,hostedOrigin,inside,loadApprovedContent,profilePaths,readRegular} from './hosted-content.mjs';
import {sha256} from './corpus-catalogue.mjs';
import {reviewApi} from './review-api.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const origin=hostedOrigin(process.env.ASTAGS_HOSTED_ORIGIN);
if(!process.env.ASTAGS_HOSTED_CONTENT||!process.env.ASTAGS_REVIEW_FILE)throw Error('Hosted mode requires explicit approved content and private review paths.');
const contentRoot=await canonicalDirectory(process.env.ASTAGS_HOSTED_CONTENT);
if(inside(root,contentRoot)||inside(contentRoot,root))throw Error('Approved content must be outside the source tree.');
const journal=path.resolve(process.env.ASTAGS_REVIEW_FILE),journalDir=await canonicalDirectory(path.dirname(journal));
if(inside(root,journalDir)||inside(contentRoot,journalDir)||inside(journalDir,contentRoot))throw Error('Review storage must be separate from source and approved content.');
const dirStat=await lstat(journalDir);if(process.platform!=='win32'&&(dirStat.mode&0o077))throw Error('Review directory must be private (chmod 700).');
try{const s=await lstat(journal);if(!s.isFile()||await realpath(journal)!==journal||(process.platform!=='win32'&&(s.mode&0o077)))throw Error('Review journal must be a private regular file (chmod 600).');}catch(e){if(e.code!=='ENOENT')throw e;}
const port=Number(process.env.PORT??8766);if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid PORT');
const content=await loadApprovedContent(contentRoot,origin.origin);
const assets=new Map();
const staticNames=['web/index.html','web/app.js','web/annotations.js','web/presentation.js','web/style.css','web/assets/astags-mark.svg','web/assets/astags-mark-mono.svg'];
const coreNames='advanced-operations alignment-review alignment availability-reconciliation availability-review compound-evidence contextual-alignment diagnostic-export document-index edition-evidence evidence-bindings evidence-provenance evidence-registry grammar-profile index ingestion interchange interpretation lexical-profile ordinal-alignment parser profile reconstruction-scopes reference-resolution run semantic-profile semantic source-context source-reconstruction source structural-roles tokenizer witness-sets workbench'.split(' ');
for(const name of [...staticNames,...coreNames.map(n=>`dist/core/${n}.js`)])assets.set('/'+name,await readRegular(root,name,4*1024*1024));
assets.set('/web/',Buffer.from(assets.get('/web/index.html').toString('utf8').replace('<body>','<body data-hosted="true">')));assets.set('/web/index.html',assets.get('/web/'));
for(const name of profilePaths)assets.set('/'+name,content.bytes.get(name));
const {sources, ...description}=content.pair.entry;
const catalogue=Buffer.from(JSON.stringify({corpora:[{...description,available:true,sourceNames:sources},{id:'isaiah',title:'Isaiah',edition:'Göttingen Septuagint',available:false,reason:'No supported edition profile.'}]}));
const evidence=Buffer.from(JSON.stringify(content.bundle));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
const sameOrigin=(req,post=false)=>req.headers['x-astags-request']==='1'&&(!post&&!req.headers.origin||req.headers.origin===origin.origin)&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
const reviews=reviewApi({file:journal,authorize:req=>sameOrigin(req,true),loadPair:async id=>id===content.pair.entry.id?content.pair:null,loadProfile:async()=>content.profileText,maxJournalBytes:64*1024*1024});
// Bounded in-memory fixed windows. Global limit also applies to distinct IPs.
const WINDOW=60_000,perIp=new Map();let globalStart=0,globalCount=0,activeReviews=0;
function allowReview(ip,now=Date.now()){
  if(now-globalStart>=WINDOW){globalStart=now;globalCount=0;perIp.clear();}
  const n=perIp.get(ip)??0;if(n>=6||globalCount>=30)return false;globalCount++;perIp.set(ip,n+1);return true;
}
function reply(req,res,status,bytes,type='text/plain; charset=utf-8',headers={}){const data=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);res.writeHead(status,{'Content-Type':type,'Content-Length':data.length,...headers});res.end(req.method==='HEAD'?undefined:data);}
const json=(req,res,status,error,headers)=>reply(req,res,status,JSON.stringify({error}),'application/json; charset=utf-8',headers);
const server=createServer({maxHeaderSize:8192,connectionsCheckingInterval:1000,requestTimeout:20_000,headersTimeout:10_000,keepAliveTimeout:5_000},async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('Strict-Transport-Security','max-age=31536000');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try{
    const ip=req.headers['x-real-ip'];if(req.headers.host!==origin.host||req.headers['x-forwarded-proto']!=='https'||typeof ip!=='string'||!isIP(ip)){reply(req,res,403,'HTTPS reverse proxy required.');return;}
    if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){reply(req,res,400,'Invalid request target.');return;}
    const url=new URL(req.url,origin),p=url.pathname;
    if(p==='/api/reviews'){
      if(req.method!=='POST'){json(req,res,405,'Submission only.',{'Allow':'POST'});return;}
      if(!sameOrigin(req,true)){json(req,res,403,'Same-origin review requests only.');return;}
      if(!allowReview(ip)||activeReviews>=2){req.resume();json(req,res,429,'Too many review requests. Please retry in a minute.',{'Retry-After':'60'});return;}
      activeReviews++;try{await reviews(url,req,res);}finally{activeReviews--;}return;
    }
    if(!['GET','HEAD'].includes(req.method)){reply(req,res,405,'Method not allowed.','text/plain; charset=utf-8',{'Allow':'GET, HEAD'});return;}
    if(['/api/catalogue','/api/catalogue-source','/api/edition-evidence'].includes(p)){
      if(!sameOrigin(req)){reply(req,res,403,'Same-origin application requests only.');return;}
      if(p==='/api/catalogue'&&!url.search){reply(req,res,200,catalogue,types['.json']);return;}
      if(p==='/api/edition-evidence'&&[...url.searchParams].length===1&&url.searchParams.get('edition')==='svtg-genesis-1974'){reply(req,res,200,evidence,types['.json']);return;}
      if(p==='/api/catalogue-source'&&[...url.searchParams].length===2&&url.searchParams.getAll('id').length===1&&url.searchParams.getAll('role').length===1&&url.searchParams.get('id')===content.pair.entry.id&&['main','app'].includes(url.searchParams.get('role'))){const bytes=content.pair[url.searchParams.get('role')];reply(req,res,200,bytes,'application/octet-stream',{'X-ASTAGS-SHA256':sha256(bytes)});return;}
      reply(req,res,400,'Invalid catalogue or evidence selection.');return;
    }
    if(p==='/'&&!url.search){res.writeHead(302,{Location:'/web/'}).end();return;}
    const bytes=assets.get(p);if(!bytes||url.search){reply(req,res,404,'Not found.');return;}
    reply(req,res,200,bytes,p==='/web/'?types['.html']:types[path.extname(p)]);
  }catch{if(!res.headersSent)reply(req,res,503,'Service temporarily unavailable.');else res.destroy();}
});
server.maxConnections=100;server.maxRequestsPerSocket=100;server.setTimeout(20_000,s=>s.destroy());
server.listen(port,'127.0.0.1',()=>console.log(`ASTAGS hosted backend: http://127.0.0.1:${server.address().port}/ (HTTPS proxy only)`));
