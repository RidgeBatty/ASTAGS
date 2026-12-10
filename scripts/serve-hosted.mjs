// Separate hosted entry point. Reverse proxy must overwrite the trusted headers;
// never bind this process to a public interface or expose it without TLS.
import {createServer} from 'node:http';
import {isIP} from 'node:net';
import {realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {hostedConfig} from './hosted-config.mjs';
import {prepareHosted} from './hosted-runtime.mjs';
import {sha256} from './corpus-catalogue.mjs';
import {reviewApi} from './review-api.mjs';
import {HOSTED_REVIEW_MAX_BYTES} from './review-repository.mjs';
const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
const config=await hostedConfig(process.argv.slice(2));
const {origin,port,content,journal,assets,releaseId}=await prepareHosted(root,config);
const health=Buffer.from(JSON.stringify({status:'ok',application:'astags',mode:'hosted',releaseId}));
const {sources, ...description}=content.pair.entry;
const catalogue=Buffer.from(JSON.stringify({corpora:[{...description,available:true,sourceNames:sources},{id:'isaiah',title:'Isaiah',edition:'Göttingen Septuagint',available:false,reason:'No supported edition profile.'}]}));
const evidence=Buffer.from(JSON.stringify(content.bundle));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
const sameOrigin=(req,post=false)=>req.headers['x-astags-request']==='1'&&(!post&&!req.headers.origin||req.headers.origin===origin.origin)&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
const reviews=reviewApi({file:journal,authorize:req=>sameOrigin(req,true),loadPair:async id=>id===content.pair.entry.id?content.pair:null,loadProfile:async()=>content.profileText,maxJournalBytes:HOSTED_REVIEW_MAX_BYTES});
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
    if(stopping){reply(req,res,503,'Service restarting.');return;}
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
    if(p==='/api/health'&&!url.search){reply(req,res,200,health,types['.json']);return;}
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
// PM2 fork-mode restart waits for active review writes to finish.
let stopping=false;
function shutdown(){if(stopping)return;stopping=true;server.close(()=>{process.exitCode=0;});}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
server.listen(port,'127.0.0.1',()=>console.log(`ASTAGS hosted backend: http://127.0.0.1:${server.address().port}/ (HTTPS proxy only)`));
