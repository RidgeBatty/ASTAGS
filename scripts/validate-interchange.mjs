import {readFileSync} from 'node:fs';
import {TextDecoder} from 'node:util';
import {validateInterchange,duplicateKey} from '../dist/core/index.js';
const args=process.argv.slice(2);
if(args.length!==1){console.error('Usage: npm run validate:interchange -- <exported-interchange.json>');process.exitCode=2;}
else try {
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(args[0]));
  const value=JSON.parse(raw),duplicate=duplicateKey(raw);
  if(duplicate!==undefined)throw Error(`Duplicate JSON key: ${duplicate}`);
  if(value && typeof value.$schema==='string' && !Object.hasOwn(value,'format'))throw Error('This is a JSON Schema definition, not an ASTAGS interchange export. Use Export interchange JSON in Results, then validate the downloaded file.');
  const result=validateInterchange(value);
  if(result.status==='invalid'){for(const issue of result.issues)console.error(`${issue.path}: ${issue.message}`);process.exitCode=1;}
  else console.log(`Valid ASTAGS interchange ${value.version} (${value.semanticStatus}); ${result.interpretations.resolved} resolved, ${result.interpretations.ambiguous} ambiguous, ${result.interpretations.unresolved} unresolved interpretations. Not scholarly validation.`);
}catch(e){console.error(`Invalid interchange: ${e.message}`);process.exitCode=1;}
