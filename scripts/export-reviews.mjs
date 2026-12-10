// Maintainer-only CLI. Redirect stdout to a private destination.
import {readFile} from 'node:fs/promises';
import {parseReviewLines,reviewJournalPath,decodeReviewJournal} from './review-repository.mjs';
try{
  const args=process.argv.slice(2);
  if(args.length>1||args.some(a=>a!=='--jsonl'))throw Error('Usage: npm run --silent reviews:export -- [--jsonl]');
  const file=reviewJournalPath();
  let raw='';try{raw=decodeReviewJournal(await readFile(file));}catch(e){if(e.code!=='ENOENT')throw e;}
  const records=parseReviewLines(raw);
  process.stdout.write(args.includes('--jsonl')?raw:JSON.stringify(records,null,2)+'\n');
}catch(e){console.error(`Review export failed: ${e.message}`);process.exitCode=1;}
