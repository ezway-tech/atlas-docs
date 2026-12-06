import type {Term} from './types';

export function findTerms(terms:Term[],query:string,lower:(s:string)=>string,compare:(a:string,b:string)=>number){
  const normalize=(s:string)=>lower(s.trim().normalize('NFC'));
  const needle=normalize(query);
  const hits=terms.map(term=>{
    const names=[term.name,...term.aliases??[]].map(normalize);
    let rank=3;
    if(!needle||names.includes(needle))rank=0;
    else if(names.some(name=>name.includes(needle)))rank=1;
    else if(normalize(term.definition).includes(needle))rank=2;
    return {term,rank};
  });
  return hits.filter(hit=>hit.rank<3).sort((a,b)=>a.rank-b.rank||compare(a.term.name,b.term.name));
}
