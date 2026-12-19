import {copyFile,lstat,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {DATA_ROOT} from './data-root';
import {AppError} from './i18n/errors';

export const JOURNAL_PATH=path.join(DATA_ROOT,'.import-journal.json');
const PREVIOUS_DB=path.join(DATA_ROOT,'.db.json.import-previous');
const DEST:Record<string,true>={
 [path.resolve(DATA_ROOT,'docs')]:true,
 [path.resolve(DATA_ROOT,'uploads')]:true,
 [path.resolve(DATA_ROOT,'history')]:true,
 [path.resolve(DATA_ROOT,'db.json')]:true,
};

export type ImportJournal={status:'preparing'|'committed';stage:string;zip:string|null;previousDb:string|null;removed:string[];committed:string[]};

function insideTmp(target:string){
 const root=path.resolve(os.tmpdir());
 const rel=path.relative(root,path.resolve(target));
 return rel!==''&&!rel.startsWith('..')&&!path.isAbsolute(rel);
}

export async function writeImportJournal(journal:ImportJournal){
 const tmp=JOURNAL_PATH+'.'+crypto.randomUUID()+'.tmp';
 await mkdir(DATA_ROOT,{recursive:true});
 await writeFile(tmp,JSON.stringify(journal));
 await rename(tmp,JOURNAL_PATH);
}

export async function recoverInterruptedImport(){
 let raw:string;
 try{raw=await readFile(JOURNAL_PATH,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}
 const journal=JSON.parse(raw) as ImportJournal;
 if(!journal||(journal.status!=='preparing'&&journal.status!=='committed'))throw new AppError('errors.importJournal.invalid');
 const localStage=path.dirname(journal.stage)===DATA_ROOT&&/^\.atlas-import-[\w-]{6}$/.test(path.basename(journal.stage));
 if(journal.stage&&!localStage&&!insideTmp(journal.stage))throw new AppError('errors.importJournal.badStage');
 if(journal.zip&&!insideTmp(journal.zip))throw new AppError('errors.importJournal.badZip');
 if(journal.previousDb&&path.resolve(journal.previousDb)!==path.resolve(PREVIOUS_DB))throw new AppError('errors.importJournal.badDb');
 const exact=(items:string[])=>{for(const item of items)if(!DEST[path.resolve(item)])throw new AppError('errors.importJournal.badPath');};
 exact(journal.removed||[]);exact(journal.committed||[]);
 if(journal.status==='preparing'){
  for(const dest of journal.committed||[]){
   // A remaining staged directory means the rename never happened.
   const staged=path.join(journal.stage,path.basename(dest));
   if(localStage&&await lstat(staged).catch(e=>{if(e.code!=='ENOENT')throw e;return null;}))continue;
   await rm(dest,{recursive:true,force:true});
  }
  for(const dest of journal.removed||[])if(path.resolve(dest)!==path.resolve(DATA_ROOT,'db.json'))await mkdir(dest,{recursive:true});
  // Older writers could stop between moving db.json and updating the journal.
  const saved=await lstat(PREVIOUS_DB).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(saved&&!saved.isFile())throw new AppError('errors.importJournal.badDb');
  if(saved&&(journal.previousDb||!await lstat(path.join(DATA_ROOT,'db.json')).catch(e=>{if(e.code!=='ENOENT')throw e;return null;}))){
   const tmp=PREVIOUS_DB+'.restore';
   await rm(tmp,{force:true});
   await copyFile(PREVIOUS_DB,tmp,1);
   await rename(tmp,path.join(DATA_ROOT,'db.json'));
  }else if(journal.previousDb)throw new AppError('errors.importJournal.badDb');
 }
 if(journal.stage)await rm(journal.stage,{recursive:true,force:true});
 if(journal.zip)await rm(journal.zip,{force:true});
 await rm(JOURNAL_PATH,{force:true});
 await rm(PREVIOUS_DB,{force:true});
}
