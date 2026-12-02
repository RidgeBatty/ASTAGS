// Local-only, read-only catalogue. Never expose a filesystem path as a URL.
import {readdir, lstat, realpath, open} from 'node:fs/promises';
import path from 'node:path';
import {constants} from 'node:fs';
const MAX_BYTES=8*1024*1024, MAX_ENTRIES=1024, MAX_FOLDERS=128, MAX_BOOKS=1024;
const safeName=s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,95}$/.test(s) && !s.endsWith('.') && !s.endsWith(' ');
async function directory(p){try{const stat=await lstat(p);return stat.isDirectory()&&!stat.isSymbolicLink();}catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')return false;throw e;}}
async function entries(p){const all=await readdir(p,{withFileTypes:true});if(all.length>MAX_ENTRIES)throw Error('Corpus folder has too many entries');return all;}
async function textFiles(p){if(!await directory(p))return new Map();const result=new Map();for(const d of await entries(p)){if(!d.isFile()||d.isSymbolicLink()||!d.name.endsWith('.txt'))continue;const stem=d.name.slice(0,-4);if(safeName(stem))result.set(stem,d.name);}return result;}
async function fileInfo(p){const stat=await lstat(p);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Not a regular corpus file');return {size:stat.size};}
export function corpusLibrary(configuredRoot){
  async function root(){if(!configuredRoot)return null;try{return await realpath(configuredRoot);}catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')return null;throw e;}}
  async function catalogue(){
    const base=await root();if(!base)return {base,folders:[]};
    const dirs=(await entries(base)).filter(d=>d.isDirectory()&&!d.isSymbolicLink()&&safeName(d.name)&&!['maintext','apparatus','legacy'].includes(d.name));
    if(dirs.length>MAX_FOLDERS)throw Error('Too many corpus folders');
    const folders=[];let bookCount=0;
    for(const folder of ['',...dirs.map(d=>d.name).sort()]){
      const p=path.join(base,folder);if(!await directory(p))continue;
      const main=await textFiles(path.join(p,'maintext')),app=await textFiles(path.join(p,'apparatus'));
      const books=[];
      for(const stem of [...new Set([...main.keys(),...app.keys()])].sort()){
        if(++bookCount>MAX_BOOKS)throw Error('Too many corpus entries');
        const info={stem,main:null,app:null};
        for(const [role,files,sub] of [['main',main,'maintext'],['app',app,'apparatus']])if(files.has(stem)){
          const name=files.get(stem),file=path.join(p,sub,name),{size}=await fileInfo(file);
          info[role]={name:[folder,sub,name].filter(Boolean).join('/'),size};
        }
        books.push(info);
      }
      if(!folder||books.length)folders.push({folder,books});
    }
    return {base,folders};
  }
  return async function handle(url,req,res){
    if(!['/api/corpora','/api/corpus'].includes(url.pathname))return false;
    // Custom header is not a CORS-safelisted header. No CORS or OPTIONS support.
    if(req.headers['x-astags-local']!=='1'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){res.writeHead(403).end('Local workbench requests only');return true;}
    if(!configuredRoot){res.writeHead(404).end('Local corpus library disabled');return true;}
    try{
      const {base,folders}=await catalogue();
      if(url.pathname==='/api/corpora'){
        if(url.search){res.writeHead(400).end('Unexpected query');return true;}
        const data=JSON.stringify({rootLabel:path.basename(configuredRoot)||'Library root',folders,maxBytes:MAX_BYTES});res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(req.method==='HEAD'?undefined:data);return true;
      }
      const folder=url.searchParams.get('folder'),stem=url.searchParams.get('book'),role=url.searchParams.get('role');
      if([...url.searchParams].length!==3||!(folder===''||safeName(folder))||!safeName(stem)||!['main','app'].includes(role)){res.writeHead(400).end('Invalid corpus selection');return true;}
      const entry=folders.find(f=>f.folder===folder)?.books.find(b=>b.stem===stem);
      if(!base||!entry?.main||!entry.app){res.writeHead(404).end('Complete corpus pair not found');return true;}
      if(entry.main.size>MAX_BYTES||entry.app.size>MAX_BYTES){res.writeHead(413).end('Corpus file exceeds 8 MiB');return true;}
      const file=path.join(base,entry[role].name);
      // Reject links/reparse redirects, including parent directories. The configured
      // root is trusted local input, not a sandbox against concurrent hostile edits.
      if(await realpath(file)!==file){res.writeHead(403).end('Linked corpus files are not allowed');return true;}
      const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
      try{const stat=await handle.stat();if(!stat.isFile()||stat.size>MAX_BYTES){res.writeHead(413).end('Invalid corpus file size or type');return true;}
        const bytes=Buffer.alloc(stat.size+1);let n=0;while(n<bytes.length){const r=await handle.read(bytes,n,bytes.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
        if(n!==stat.size){res.writeHead(409).end('Corpus changed while reading; reopen the library');return true;}
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':n}).end(req.method==='HEAD'?undefined:bytes.subarray(0,n));return true;
      }finally{await handle.close();}
    }catch{res.writeHead(503).end('Cannot read local corpus library; check the configured folder and restart or retry.');return true;}
  };
}
