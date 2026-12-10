// Run in the inactive candidate before RBM changes current. Read-only.
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {readRegular} from './hosted-content.mjs';
import './review-api.mjs';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {hostedConfig} from './hosted-config.mjs';
import {prepareHosted} from './hosted-runtime.mjs';
const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
const config=await hostedConfig(process.argv.slice(2));
const expectedId=config.rbm?process.env.RBM_RELEASE_ID:undefined;
if(config.rbm&&!expectedId)throw Error('RBM candidate validation requires RBM_RELEASE_ID.');
for(const name of ['scripts/serve-hosted.mjs',...(config.rbm?['ecosystem.config.cjs']:[])]){
  await readRegular(root,name,4*1024*1024);
  execFileSync(process.execPath,['--check',path.join(root,name)],{stdio:'pipe'});
}
const result=await prepareHosted(root,config,{expectedId});
console.log(`ASTAGS hosted candidate validated${result.releaseId?' ('+result.releaseId+')':''}.`);
