import type {Term} from './types';

export function indexTerms(terms:Term[],lower:(s:string)=>string,compare:(a:string,b:string)=>number){
 const normalize=(s:string)=>lower(s.trim().normalize('NFC'));
 const rows=terms.map((term,index)=>({
  index,names:[term.name,...term.aliases??[]].map(normalize),definition:normalize(term.definition)
 }));
 return (query:string)=>{
  const needle=normalize(query);
  const hits:{index:number;rank:number}[]=[];
  for(const {index,names,definition} of rows){
   if(!needle||names.includes(needle))hits.push({index,rank:0});
   else if(names.some(name=>name.includes(needle)))hits.push({index,rank:1});
   else if(definition.includes(needle))hits.push({index,rank:2});
  }
  return hits.sort((a,b)=>a.rank-b.rank||compare(terms[a.index].name,terms[b.index].name));
 };
}

export function findTerms(terms:Term[],query:string,lower:(s:string)=>string,compare:(a:string,b:string)=>number){
 return indexTerms(terms,lower,compare)(query).map(({index,rank})=>({term:terms[index],rank}));
}
