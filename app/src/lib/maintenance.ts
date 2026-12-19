import path from 'node:path';
import {copyFile,lstat,mkdir,readdir,readFile,rename,rm,writeFile,statfs} from 'node:fs/promises';
import {ROOT,withLibraryLock} from './store';
import {expireTrash} from './trash';
import {exportZip} from './backup';
import {AppError} from './i18n/errors';

const dir=path.join(ROOT,'.atlas-backups');
const config=path.join(dir,'schedule.json');
const day=86400000;
async function exists(){
 const info=await lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
 if(info&&!info.isDirectory())throw new AppError('maintenance.conflict');
 return !!info;
}
async function archives(){
 return (await readdir(dir,{withFileTypes:true})).filter(e=>e.isFile()&&/^atlas-\d{13}\.zip$/.test(e.name)).map(e=>e.name).sort().reverse();
}
export async function schedule(){
 if(!await exists())return {days:0,last:0};
 const raw=await readFile(config,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return '{}';});
 const {days}=JSON.parse(raw);
 return {days:days===1||days===7?days:0,last:Number((await archives())[0]?.slice(6,-4))||0};
}
export async function setSchedule(days:number){
 if(![0,1,7].includes(days))throw new AppError('errors.settings.unsupported');
 await withLibraryLock(async()=>{
  if(!await exists())await mkdir(dir);
  const tmp=config+'.'+crypto.randomUUID();
  await writeFile(tmp,JSON.stringify({days}),{flag:'wx'});
  await rename(tmp,config);
 });
 // A check already in progress may have read the previous schedule.
 if(running)await running.catch(()=>{});
 return maintain();
}
let running:Promise<Awaited<ReturnType<typeof schedule>>>|undefined;
export function maintain(){
 return running??=run().finally(()=>{running=undefined;});
}
async function run(){
 const state=await schedule();
 if(state.days&&Date.now()-state.last>=state.days*day){
  const zip=await exportZip();
  const temp=path.join(dir,crypto.randomUUID()+'.tmp');
  try{
   const disk=await statfs(dir);
   if(disk.bavail*disk.bsize<zip.bytes+16*1024*1024)throw new AppError('maintenance.space');
   await copyFile(zip.file,temp,1);
   if((await schedule()).days!==state.days)return schedule();
   await rename(temp,path.join(dir,'atlas-'+Date.now()+'.zip'));
   for(const old of (await archives()).slice(7))await rm(path.join(dir,old));
  }finally{await zip.cleanup();await rm(temp,{force:true});}
 }
 await withLibraryLock(expireTrash);
 return schedule();
}
