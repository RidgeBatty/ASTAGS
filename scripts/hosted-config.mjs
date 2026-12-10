// Explicit production config; a file, when selected, is authoritative. Never
// merge stale PM2/SSH environment variables into a deployment's configuration.
import {lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {parseEnv} from 'node:util';
import {canonicalDirectory,inside,readRegular} from './hosted-content.mjs';
const keys=new Set(['NODE_ENV','PORT','ASTAGS_HOSTED_ORIGIN','ASTAGS_HOSTED_CONTENT','ASTAGS_REVIEW_FILE']);
export async function hostedConfig(args,env=process.env){
  let file=null,rbm=false;
  for(let i=0;i<args.length;i++){
    if(args[i]==='--config'&&!file&&args[i+1]&&!args[i+1].startsWith('--'))file=args[++i];
    else if(args[i]==='--rbm'&&!rbm)rbm=true;
    else throw Error('Usage: [--config /absolute/private/astags.env] [--rbm]');
  }
  if(rbm&&!file)throw Error('RBM mode requires an explicit production configuration file.');
  if(!file)return {env,rbm,file:null};
  if(!path.isAbsolute(file)||path.resolve(file)!==file)throw Error('Use an absolute, normalized configuration path.');
  const parent=await canonicalDirectory(path.dirname(file));
  const stat=await lstat(file);
  if(!stat.isFile()||await realpath(file)!==file||(process.platform!=='win32'&&(stat.mode&0o077)))throw Error('Configuration must be a private regular file (chmod 600).');
  const values=parseEnv(new TextDecoder('utf-8',{fatal:true}).decode(await readRegular(parent,path.basename(file),16*1024)));
  if(Object.keys(values).some(k=>!keys.has(k))||values.NODE_ENV!=='production')throw Error('Invalid production configuration keys or NODE_ENV.');
  if(!/^[0-9]+$/.test(values.PORT??'')||Number(values.PORT)<1||Number(values.PORT)>65535)throw Error('Production configuration requires an explicit valid PORT.');
  for(const key of ['ASTAGS_HOSTED_CONTENT','ASTAGS_REVIEW_FILE'])if(!values[key]||!path.isAbsolute(values[key])||path.resolve(values[key])!==values[key])throw Error(`${key} must be an absolute, normalized path.`);
  return {env:values,rbm,file};
}
export function assertExternalConfig(root,config,contentRoot,journal){
  if(config.file&&(inside(root,config.file)||inside(contentRoot,config.file)||config.file===journal))throw Error('Configuration must be outside the application, approved content and review journal.');
}
