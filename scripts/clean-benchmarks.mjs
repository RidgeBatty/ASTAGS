// Delete only known generated outputs, never fixtures, baseline definitions,
// arbitrary filenames, private corpora, source data or review journals.
import {lstat,realpath,unlink} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const current=['gen.json','gen-review.json','semantic-gen.json','gen-diagnostics.json','gen-diagnostics.md','integration-a.json','integration-b.json','semantic-integration-repeat.json','semantic-test-synthetic.json','gen-diagnostics-integration-a.json','gen-diagnostics-integration-b.json','gen-diagnostics-integration-a.md','gen-diagnostics-integration-b.md'];
const historical=['semantic-p01.json','semantic-p02.json','semantic-p03.json','semantic-p04.json','semantic-p05.json'];
export async function cleanBenchmarks(root,{apply=false,includeHistorical=false,log=console.log}={}){
  const dir=path.join(path.resolve(root),'benchmark-results');
  try{const info=await lstat(dir);if(!info.isDirectory()||info.isSymbolicLink()||await realpath(dir)!==dir)throw Error('Refusing linked or non-directory benchmark-results.');}catch(e){if(e.code==='ENOENT'){log('No benchmark-results directory.');return {count:0,bytes:0};}throw e;}
  const candidates=[];
  for(const name of [...current,...(includeHistorical?historical:[])]){
    const file=path.join(dir,name);try{const info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||await realpath(file)!==file){log(`Skipped unsafe path: benchmark-results/${name}`);continue;}candidates.push({name,file,size:info.size,dev:info.dev,ino:info.ino});}catch(e){if(e.code!=='ENOENT')throw e;}
  }
  let count=0,bytes=0;
  for(const c of candidates){if(apply){const info=await lstat(c.file);if(!info.isFile()||info.isSymbolicLink()||info.dev!==c.dev||info.ino!==c.ino||await realpath(c.file)!==c.file)throw Error(`File changed during cleanup: ${c.name}`);await unlink(c.file);}log(`${apply?'Removed':'Would remove'} benchmark-results/${c.name} (${c.size} bytes)`);count++;bytes+=c.size;}
  log(`${apply?'Removed':'Dry run:'} ${count} files, ${bytes} bytes (${(bytes/1048576).toFixed(2)} MiB).`);
  if(!includeHistorical)log('Historical comparison snapshots retained. Use --include-historical only after archiving them.');
  if(!apply)log('No files changed. Add --apply to delete listed files.');return {count,bytes};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2);if(args.some(a=>!['--apply','--include-historical'].includes(a))||new Set(args).size!==args.length)throw Error('Usage: npm run clean:benchmarks -- [--apply] [--include-historical]');
  await cleanBenchmarks(fileURLToPath(new URL('../',import.meta.url)),{apply:args.includes('--apply'),includeHistorical:args.includes('--include-historical')});
}
