import {withLibraryLock,writeDB} from './store';
import {AppError} from './http';

export function jsonRename(id:string,input:unknown,find:(id:string)=>Promise<unknown>){
 const title=typeof input==='string'?input.trim():'';
 if(!title||title.length>180)throw new AppError('terms.invalid');
 return withLibraryLock(async()=>{
   if(!await find(id))throw new AppError('errors.doc.notFound',404);
   await writeDB(db=>{db.docTitles={...db.docTitles,[id]:title};});
   return Response.json({ok:true});
 });
}
