// The only source-evidence HTTP boundary: fixed local collections, never arbitrary file URLs.
import path from 'node:path';
import { lstat, realpath, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { loadEvidenceManifest, loadEditionEvidence } from '../dist/core/edition-evidence.js';
const MAX_FILE_BYTES=2*1024*1024, MAX_TOTAL_BYTES=8*1024*1024;
export function editionEvidence(collections){
  return async function handle(url,req,res){
    if(url.pathname!=='/api/edition-evidence')return false;
    if(req.headers['x-astags-local']!=='1'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){res.writeHead(403).end('Local workbench requests only');return true;}
    const id=url.searchParams.get('edition');
    if([...url.searchParams].length!==1||!id){res.writeHead(400).end('Select one configured edition');return true;}
    const config=collections.get(id);if(!config){res.writeHead(404).end('No evidence collection configured');return true;}
    let total=0;
    try{
      const dir=path.resolve(config.directory);
      if(await realpath(dir)!==dir||!(await lstat(dir)).isDirectory())throw Error('Linked evidence directory');
      async function read(name){
        const file=path.join(dir,name),stat=await lstat(file);
        if(!stat.isFile()||stat.isSymbolicLink()||await realpath(file)!==file)throw Error('Linked or non-regular evidence file');
        const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
        try{const info=await handle.stat();if(!info.isFile()||info.size>MAX_FILE_BYTES||total+info.size>MAX_TOTAL_BYTES)throw Error('Evidence file or bundle exceeds size limit');
          const bytes=Buffer.alloc(info.size+1);let n=0;while(n<bytes.length){const r=await handle.read(bytes,n,bytes.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
          if(n!==info.size)throw Error('Evidence changed while reading');total+=n;return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n));
        }finally{await handle.close();}
      }
      const manifest=await read('manifest.json'),decl=loadEvidenceManifest(manifest,config.sourceEdition),files=Object.create(null);
      for(const {file} of [...decl.sourceDocuments,...decl.evidenceFiles])files[file]=await read(file);
      const bundle={manifest,files};loadEditionEvidence(bundle,config.sourceEdition);
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(req.method==='HEAD'?undefined:JSON.stringify(bundle));
    }catch(error){
      const missing=['ENOENT','ENOTDIR'].includes(error?.code);res.writeHead(missing?404:422).end(missing?'Local edition evidence is missing':'Local edition evidence is invalid or unreadable');
      // Validation messages contain field names/ordinals only; do not log source text or disk paths.
      if(!missing&&error?.message?.startsWith('Invalid edition evidence:'))console.warn(error.message);
    }
    return true;
  };
}
