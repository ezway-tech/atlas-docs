import type {DocInfo,Folder,Comment,Term} from './types';
import {lowerText,compareText} from './i18n/format';
import type {Locale} from './i18n/locales';
import {indexTerms} from './term-search';

export type SearchMode='all'|'docs'|'terms';
export type SearchRequest={query:string;mode:SearchMode;scope:string|null};
export type LibraryData={locale:Locale;docs:DocInfo[];folders:Folder[]};
export type SearchData={comments:Comment[];terms:Term[]};
export type WorkerRequest={library:LibraryData}|{extra:Partial<SearchData>}|{id:number;request:SearchRequest};

function snippet(text:string,needle:string,lower:(v:string)=>string){
 const src=text.replace(/\s+/g,' ').trim();
 const i=needle?lower(src).indexOf(needle):-1;
 if(i<0)return src.slice(0,80);
 const start=Math.max(0,i-24),end=Math.min(src.length,start+80);
 return (start?'…':'')+src.slice(start,end)+(end<src.length?'…':'');
}

// Keep the complete matching subset for longer queries only when the scan reached the end.
function indexRows<T>(rows:T[],key:(row:T)=>string,path:(row:T)=>string){
 const all=rows.map((row,index)=>({index,text:key(row),path:path(row)}));
 let previous='',folder:string|null=null,candidates=all;
 return (needle:string,scope:string|null,includeRoot=false)=>{
  const source=scope===folder&&needle.startsWith(previous)?candidates:all;
  const hits:typeof all=[];
  for(const row of source){
   if(scope&&!(includeRoot&&row.path===scope)&&!row.path.startsWith(scope+'/'))continue;
   if(row.text.includes(needle))hits.push(row);
   if(hits.length===15)return hits.map(hit=>hit.index);
  }
  previous=needle;
  folder=scope;
  candidates=hits;
  return hits.map(hit=>hit.index);
 };
}

export function createIndex({locale,docs,folders}:LibraryData){
 const lower=(s:string)=>lowerText(locale,s);
 const compare=(a:string,b:string)=>compareText(locale,a,b);
 const documents=indexRows(docs,d=>lower([d.title,d.description,d.text].join(' ')),d=>d.id);
 const directories=indexRows(folders,f=>lower(f.title+' '+f.path),f=>f.path);
 let comments:Comment[]=[];
 const byComment=(rows:Comment[])=>indexRows(rows,c=>lower(c.content+' '+c.quote),c=>c.docId);
 let messages=byComment(comments),terms=indexTerms([],lower,compare);
 return {
  update(data:Partial<SearchData>){
   if(data.comments){comments=data.comments;messages=byComment(comments);}
   if(data.terms)terms=indexTerms(data.terms,lower,compare);
  },
  search({query,scope,mode}:SearchRequest){
   const needle=lower(query);
   return {
    folders:mode==='all'?directories(needle,scope,true):[],
    docs:mode==='terms'?[]:documents(needle,scope).map(index=>{
     const d=docs[index];
     const titleHit=!needle||lower(d.title).includes(needle);
     const jump=!titleHit&&lower(d.text).includes(needle);
     const detail=titleHit?(d.category||d.description):snippet(jump?d.text:d.description,needle,lower);
     return {index,detail,jump};
    }),
    comments:mode!=='all'?[]:messages(needle,scope).map(index=>{
     const c=comments[index];
     return {index,detail:snippet(c.quote?c.quote+' — '+c.content:c.content,needle,lower)};
    }),
    terms:!scope&&mode!=='docs'&&(query||mode==='terms')?terms(query):[]
   };
  }
 };
}
export type SearchIndex=ReturnType<typeof createIndex>;
export type SearchHits=ReturnType<SearchIndex['search']>;
export type WorkerReply={id:number;hits:SearchHits};
