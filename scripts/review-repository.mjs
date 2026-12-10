// Single-writer append-only repository. No HTTP read/list/export route.
import {mkdir,open, lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';

// Outside the source tree by default so developer snapshots do not collect private notes.
export function reviewJournalPath(){return path.resolve(process.env.ASTAGS_REVIEW_FILE||path.join(homedir(),'.astags','reviews.jsonl'));}
export function parseReviewLines(text){
  if(text && !text.endsWith('\n'))throw Error('Incomplete review journal; inspect and repair before further writes');
  const records=text?text.slice(0,-1).split('\n').map(line=>JSON.parse(line)):[];
  if(records.some(r=>r?.format!=='astags-research-review'||r.version!==1||typeof r.id!=='string'||typeof r.requestId!=='string'||typeof r.requestHash!=='string'))throw Error('Invalid review journal record');
  return records;
}
export function reviewRepository(file){
  let pending=Promise.resolve();
  async function append(record,requestHash){
    await mkdir(path.dirname(file),{recursive:true,mode:0o700});
    try{if(!(await lstat(file)).isFile())throw Error('Review journal must be a regular file');}catch(e){if(e.code!=='ENOENT')throw e;}
    const handle=await open(file,constants.O_RDWR|constants.O_APPEND|constants.O_CREAT|(constants.O_NOFOLLOW??0),0o600);
    try{
      if(!(await handle.stat()).isFile())throw Error('Review journal must be a regular file');
      const existing=parseReviewLines(await handle.readFile('utf8'));
      const previous=existing.find(r=>r.requestId===record.requestId);
      if(previous){if(previous.requestHash!==requestHash)throw Object.assign(Error('Submission ID already used for a different note'),{status:409});return previous;}
      const saved={format:'astags-research-review',version:1,id:randomUUID(),submittedAt:new Date().toISOString(),triageStatus:'new',...record,requestHash};
      await handle.writeFile(JSON.stringify(saved)+'\n','utf8');await handle.sync();return saved;
    }finally{await handle.close();}
  }
  return {save(record,hash){const result=pending.then(()=>append(record,hash));pending=result.catch(()=>{});return result;}};
}
