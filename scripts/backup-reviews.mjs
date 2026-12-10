// Maintainer-only, exclusive private backup. Stop the single writer first.
import {open,lstat,realpath,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {reviewJournalPath,parseReviewLines} from './review-repository.mjs';
const [destination,...extra]=process.argv.slice(2);
if(!destination||extra.length)throw Error('Usage: npm run reviews:backup -- /private/backup/reviews-YYYY-MM-DD.jsonl');
const source=reviewJournalPath(),target=path.resolve(destination),parent=path.dirname(target);
if(target===source||await realpath(parent)!==parent||!(await lstat(parent)).isDirectory())throw Error('Use an existing, separate, non-linked backup directory.');
if(process.platform!=='win32'&&((await lstat(parent)).mode&0o077))throw Error('Backup directory must be private (chmod 700).');
if(!(await lstat(source)).isFile()||await realpath(source)!==source)throw Error('Review journal must be a regular file.');
const input=await open(source,constants.O_RDONLY|(constants.O_NOFOLLOW??0));let raw;
try{const before=await input.stat();if(before.size>128*1024*1024)throw Error('Journal exceeds backup size limit.');raw=await input.readFile();const after=await input.stat();if(raw.length!==before.size||after.size!==before.size||before.mtimeMs!==after.mtimeMs)throw Error('Journal changed during backup; stop the server and retry.');}finally{await input.close();}
const records=parseReviewLines(new TextDecoder('utf-8',{fatal:true}).decode(raw));
const output=await open(target,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW??0),0o600);
try{await output.writeFile(raw);await output.sync();}catch(e){await output.close();await unlink(target);throw e;}await output.close();
console.log(`Backed up ${records.length} review records (${raw.length} bytes).`);
