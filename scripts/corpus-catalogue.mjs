// Fixed, server-owned catalogue. No request parameter is used as a path.
// This is still a local evaluation service, not a public distribution licence.
import {lstat, realpath, open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';

const MAX_BYTES=8*1024*1024;
const entries=[
  {id:'genesis-1974',title:'Genesis',edition:'Göttingen Septuagint',editor:'John William Wevers',year:1974,
    profileId:'svtg-genesis-1974-profile',editionId:'svtg-genesis-1974',work:'Genesis',
    coverage:'Sample apparatus passages',sources:{main:'maintext/gen.txt',app:'apparatus/gen.txt'}},
  {id:'isaiah',title:'Isaiah',edition:'Göttingen Septuagint',reason:'No supported edition profile.'}
];
const missing=e=>['ENOENT','ENOTDIR'].includes(e.code);

async function inspect(base,name){
  const file=path.join(base,name);
  // Refuse linked descendants; the configured root itself is trusted local configuration.
  const parent=await lstat(path.dirname(file));
  if(!parent.isDirectory()||parent.isSymbolicLink())return null;
  const stat=await lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||await realpath(file)!==file)return null;
  return {file,size:stat.size};
}
async function pair(base,entry){
  if(!base||!entry.sources)return {reason:'Source files are not available.'};
  try{
    const [main,app]=await Promise.all(['main','app'].map(role=>inspect(base,entry.sources[role])));
    if(!main||!app)return {reason:'Source files are not available.'};
    if(main.size>MAX_BYTES||app.size>MAX_BYTES)return {reason:'Source file exceeds the 8 MiB limit.',status:413};
    return {main,app};
  }catch(e){if(missing(e))return {reason:'Source files are not available.'};throw e;}
}
// Use the same allowlisted file reader for delivery and review validation.
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
async function readSource(file){
  const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await handle.stat();if(!stat.isFile()||stat.size>MAX_BYTES)throw Object.assign(Error('Invalid corpus file size or type'),{status:413});
    const bytes=Buffer.alloc(stat.size+1);let n=0;while(n<bytes.length){const r=await handle.read(bytes,n,bytes.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
    if(n!==stat.size)throw Object.assign(Error('Corpus changed while reading; reopen the catalogue'),{status:409});
    return bytes.subarray(0,n);
  }finally{await handle.close();}
}
async function canonicalRoot(configuredRoot){if(!configuredRoot)return null;try{return await realpath(configuredRoot);}catch(e){if(missing(e))return null;throw e;}}
export async function readCataloguePair(configuredRoot,id){
  const entry=entries.find(e=>e.id===id);if(!entry?.sources)return null;
  const p=await pair(await canonicalRoot(configuredRoot),entry);if(!p.main)return null;
  const [main,app]=await Promise.all([readSource(p.main.file),readSource(p.app.file)]);
  return {entry,main,app};
}
export function corpusCatalogue(configuredRoot){
  const root=()=>canonicalRoot(configuredRoot);
  return async function handle(url,req,res){
    if(!['/api/catalogue','/api/catalogue-source'].includes(url.pathname))return false;
    if(req.headers['x-astags-local']!=='1'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){res.writeHead(403).end('Local workbench requests only');return true;}
    try{
      if(url.pathname==='/api/catalogue'){
        if(url.search){res.writeHead(400).end('Unexpected query');return true;}
        const base=await root();
        const corpora=await Promise.all(entries.map(async entry=>{
          const {sources,reason,...description}=entry;
          if(!sources)return {...description,available:false,reason};
          const p=await pair(base,entry);
          return {...description,available:!!p.main,...(p.reason?{reason:p.reason}:{sourceNames:sources})};
        }));
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(req.method==='HEAD'?undefined:JSON.stringify({corpora}));return true;
      }
      const params=url.searchParams,id=params.get('id'),role=params.get('role');
      if([...params].length!==2||params.getAll('id').length!==1||params.getAll('role').length!==1||!['main','app'].includes(role)){res.writeHead(400).end('Invalid corpus selection');return true;}
      const entry=entries.find(e=>e.id===id);
      if(!entry?.sources){res.writeHead(404).end('Corpus unavailable');return true;}
      const p=await pair(await root(),entry);
      if(!p.main){res.writeHead(p.status??404).end('Corpus unavailable');return true;}
      const bytes=await readSource(p[role].file);
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,'X-ASTAGS-SHA256':sha256(bytes)}).end(req.method==='HEAD'?undefined:bytes);return true;
    }catch(e){res.writeHead(e.status??503).end(e.status?e.message:'Corpus catalogue is temporarily unavailable.');return true;}
  };
}
