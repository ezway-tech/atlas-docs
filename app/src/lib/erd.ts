export const dialects=['postgres','mysql','mssql','oracle','sqlite','snowflake'] as const;
export type Dialect=typeof dialects[number];
export type Point={x:number;y:number};
export type View={
  name:string;
  positions:Record<string,Point>;
  pinned:string[];
  groups:{name:string;members:string[];closed:boolean}[];
  detail:'all'|'keys'|'names';
  expanded:string[];
  focus?:string;
};
export function newView(name='ERD'):View{
  return {name,positions:{},pinned:[],groups:[],expanded:[],detail:'all'};
}
export type Relation={
  cardinality?:'1-1'|'N-1'|'N-N';
  from:string;to:string;fromColumns:string[];toColumns:string[];
  onDelete?:string;onUpdate?:string;logical?:boolean;line?:number;endLine?:number;name?:string;
};
export type Column={
  name:string;type:string;pk:boolean;unique?:boolean;required?:boolean;increment?:boolean;
  defaultValue?:string;line?:number;note?:string;
};
export type Table={
  name:string;columns:Column[];line?:number;endLine?:number;external?:boolean;
  indexes?:{columns:string[];unique:boolean;name?:string}[];
  note?:string;
};
export type Multiplicity='1'|'0..1'|'0..*'|'1..*';
export function relationEnds(ref:Relation,source:Table|undefined,minimums?:Record<string,boolean>){
  const key=JSON.stringify([ref.from,ref.fromColumns,ref.to,ref.toColumns]);
  const many=(side:string):Multiplicity=>minimums?.[key+side]?'1..*':'0..*';
  const required=ref.fromColumns.every(name=>source?.columns.some(c=>c.name===name&&(c.pk||c.required)));
  // A required FK guarantees a parent per child, not a child per parent.
  const from:Multiplicity=ref.cardinality==='1-1'?'0..1':many('from');
  const to:Multiplicity=ref.cardinality==='N-N'?many('to'):required?'1':'0..1';
  return {key,from,to};
}
export type DiagramIssue={message:string;line?:number;column?:number};
export type Diagram={
  tables:Table[];refs:Relation[];dbml:string;warnings:string[];error?:string;
  issues?:DiagramIssue[];
  groups?:{name:string;members:string[]}[];
};
export type AtlasLayout={
  views:View[];links:Record<string,string[]>;logical:Relation[];dialect?:Dialect;
  sources?:{name:string;start:number;doc?:string}[];
  origins?:Record<string,number>;
};
export const defaultLayout=():AtlasLayout=>({views:[newView()],links:{},logical:[]});
const marker=/^\/\/ atlas-erd:1 (.+)\r?$/m;
export function separateLayout(source:string){
  const match=marker.exec(source);
  const body=source.replace(marker,'').trimEnd();
  if(!match)return {body,layout:defaultLayout()};
  const layout:AtlasLayout=JSON.parse(match[1]);
  if(!layout||!Array.isArray(layout.views)||!layout.views.length||!Array.isArray(layout.logical)||!layout.links||Array.isArray(layout.links)||typeof layout.links!=='object')throw Error('Invalid ERD layout');
  for(const view of layout.views){
    if(!view||!['all','names','keys'].includes(view.detail)||typeof view.name!=='string'||!Array.isArray(view.groups)||!Array.isArray(view.pinned)||!Array.isArray(view.expanded)||
      !view.positions||Array.isArray(view.positions)||Object.values(view.positions).some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))||
      view.groups.some(g=>typeof g.name!=='string'||!Array.isArray(g.members)||g.members.some(member=>typeof member!=='string')))throw Error('Invalid ERD view');
  }
  if(layout.origins&&Object.values(layout.origins).some(n=>!Number.isSafeInteger(n)||n<1))throw Error('Invalid ERD origins');
  if(layout.dialect!==undefined&&!dialects.includes(layout.dialect))throw Error('Invalid ERD dialect');
  if(layout.sources&&(!Array.isArray(layout.sources)||layout.sources.some(item=>
    typeof item?.name!=='string'||!Number.isSafeInteger(item.start)||item.start<1||
    item.doc!==undefined&&typeof item.doc!=='string')))throw Error('Invalid ERD sources');
  if(Object.values(layout.links).some(ids=>!Array.isArray(ids)||ids.some(id=>typeof id!=='string')))throw Error('Invalid ERD links');
  const fields=(items:string[])=>Array.isArray(items)&&items.length>0&&items.every(s=>typeof s==='string'&&!!s);
  if(layout.logical.some(r=>!r||typeof r.from!=='string'||typeof r.to!=='string'||!fields(r.fromColumns)||
    !fields(r.toColumns)||r.fromColumns.length!==r.toColumns.length))throw Error('Invalid ERD references');
  layout.logical=layout.logical.map(r=>({...r,logical:true}));
  return {body,layout};
}
export function designFile(body:string,layout:AtlasLayout){
  return body.trimEnd()+'\n\n// atlas-erd:1 '+JSON.stringify(layout)+'\n';
}
const identifier=(name:string)=>'"'+name.replaceAll('"','""')+'"';
const qualified=(name:string)=>name.split('.').map(identifier).join('.');
const tuple=(cols:string[])=>cols.length===1?identifier(cols[0]):'('+cols.map(identifier).join(', ')+')';
const note=(str:string)=>"'" + str.replaceAll('\\','\\\\').replaceAll("'","\\'").replaceAll('\n','\\n')+"'";
export function toDbml({tables,refs,groups}:Pick<Diagram,'tables'|'refs'|'groups'>){
  const blocks=tables.filter(table=>!table.external).map(table=>{
    const keys=table.columns.filter(c=>c.pk).map(c=>c.name);
    const lines=table.columns.map(c=>{
      const settings=[c.pk&&keys.length===1&&'pk',c.unique&&'unique',c.required&&'not null',c.increment&&'increment',
        c.defaultValue&&'default: '+c.defaultValue,c.note&&'note: '+note(c.note)].filter(Boolean);
      const type=/\s/.test(c.type)?identifier(c.type):c.type;
      return '  '+identifier(c.name)+' '+type+(settings.length?' ['+settings.join(', ')+']':'');
    });
    const indexes=(table.indexes||[]).map(index=>{
      const opts=[index.unique&&'unique',index.name&&'name: '+note(index.name)].filter(Boolean);
      return '    '+tuple(index.columns)+(opts.length?' ['+opts.join(', ')+']':'');
    });
    if(keys.length>1)indexes.unshift('    '+tuple(keys)+' [pk]');
    if(indexes.length)lines.push('  indexes {',...indexes,'  }');
    if(table.note)lines.push('  Note: '+note(table.note));
    return 'Table '+qualified(table.name)+' {\n'+lines.join('\n')+'\n}';
  });
  for(const ref of refs){
    if(ref.logical)continue;
    const actions=[ref.onDelete&&'delete: '+ref.onDelete.toLowerCase(),ref.onUpdate&&'update: '+ref.onUpdate.toLowerCase()].filter(Boolean);
    blocks.push('Ref'+(ref.name?' '+identifier(ref.name):'')+': '+qualified(ref.from)+'.'+tuple(ref.fromColumns)+(ref.cardinality==='1-1'?' - ':ref.cardinality==='N-N'?' <> ':' > ')+
      qualified(ref.to)+'.'+tuple(ref.toColumns)+(actions.length?' ['+actions.join(', ')+']':''));
  }
  const known=new Set(tables.map(table=>table.name));
  for(const group of groups||[]){
    const members=group.members.filter(name=>known.has(name));
    if(members.length)blocks.push('TableGroup '+qualified(group.name)+' {\n  '+members.map(qualified).join('\n  ')+'\n}');
  }
  return blocks.join('\n\n')+'\n';
}

export function isUnique(table:Table,names:string[]){
  const matches=(cols:string[])=>cols.length===names.length&&cols.every(n=>names.includes(n));
  return !!(matches(table.columns.filter(c=>c.pk).map(c=>c.name))||
    (names.length===1&&table.columns.some(c=>c.name===names[0]&&c.unique))||
    table.indexes?.some(i=>i.unique&&matches(i.columns)));
}
export function compatible(a:string,b:string){
  const family=(s:string)=>s.toLowerCase().replace(/\(.+?\)/g,'').trim().replace(/^(int4|integer)$/,'int').replace(/^int8$/,'bigint').replace(/^character varying$/,'varchar');
  return family(a)===family(b);
}
export function joinPath(refs:Relation[],start:string,end:string){
  const queue=[{name:start,steps:[] as Relation[]}],seen=new Set([start]);
  for(const {name,steps} of queue){
    if(name===end)return steps;
    for(const r of refs){
      const next=r.from===name?r.to:r.to===name?r.from:'';
      if(!next||seen.has(next))continue;
      seen.add(next);
      queue.push({name:next,steps:[...steps,r]});
    }
  }
  return [];
}
export function joinQuery(refs:Relation[],start:string,end:string,dialect:Dialect){
  const quote=(s:string)=>dialect==='mysql'?'\x60'+s.replaceAll('\x60','\x60\x60')+'\x60':dialect==='mssql'?'['+s.replaceAll(']',']]')+']':identifier(s);
  const table=(s:string)=>s.split('.').map(quote).join('.');
  const path=joinPath(refs,start,end);
  if(!path.length)return '';
  let current=start;
  const lines=['SELECT *','FROM '+table(current)];
  for(const r of path){
    current=r.from===current?r.to:r.from;
    lines.push('JOIN '+table(current)+' ON '+r.fromColumns.map((c,i)=>table(r.from)+'.'+quote(c)+' = '+table(r.to)+'.'+quote(r.toColumns[i])).join(' AND '));
  }
  return lines.join('\n')+';';
}

export function differences(before:Diagram,after:Diagram){
  const changes:{name:string;old:string;next:string;risk:boolean;affected:string[]}[]=[];
  for(const table of before.tables){
    const other=after.tables.find(t=>t.name===table.name);
    const affected=(field?:string)=>before.refs.filter(r=>(r.from===table.name&&(!field||r.fromColumns.includes(field)))||(r.to===table.name&&(!field||r.toColumns.includes(field)))).map(r=>r.from+' → '+r.to);
    if(!other)changes.push({name:table.name,old:table.name,next:'',risk:true,affected:affected()});
    else for(const col of table.columns){
      const next=other.columns.find(c=>c.name===col.name);
      const describe=(c:Column)=>[c.type,c.pk?'PK':'',c.unique?'UQ':'',c.required?'NOT NULL':'',c.defaultValue||''].filter(Boolean).join(' ');
      if(!next||describe(col)!==describe(next))changes.push({name:table.name+'.'+col.name,old:describe(col),next:next?describe(next):'',risk:!next||col.type!==next.type||!!next.required&&!col.required,affected:affected(col.name)});
    }
  }
  for(const table of after.tables){
    const old=before.tables.find(t=>t.name===table.name);
    if(!old)changes.push({name:table.name,old:'',next:table.name,risk:false,affected:[]});
    else for(const col of table.columns)if(!old.columns.some(c=>c.name===col.name))changes.push({name:table.name+'.'+col.name,old:'',next:col.type,risk:!!col.required&&!col.defaultValue,affected:[]});
  }
  const describe=(r:Relation)=>r.from+'.'+r.fromColumns.join(', ')+' → '+r.to+'.'+r.toColumns.join(', ')+' '+(r.onDelete||'')+' '+(r.onUpdate||'');
  const oldRefs=before.refs.map(describe),newRefs=after.refs.map(describe);
  for(const r of oldRefs)if(!newRefs.includes(r))changes.push({name:r,old:'FK',next:'',risk:false,affected:[]});
  for(const r of newRefs)if(!oldRefs.includes(r))changes.push({name:r,old:'',next:'FK',risk:false,affected:[]});
  return changes;
}

export function editTable(diagram:Diagram,old:Table|undefined,next:Table,previousNames:string[]){
  const renamed=(name:string)=>old?.name===name?next.name:name;
  const field=(name:string)=>next.columns[previousNames.indexOf(name)]?.name||name;
  const cols=(table:string,names:string[])=>table===old?.name?names.map(field):names;
  const tables=old?diagram.tables.map(t=>t===old?{...next,indexes:next.indexes?.map(i=>({...i,columns:i.columns.map(field)}))}:t):[...diagram.tables,next];
  const refs=diagram.refs.map(r=>({...r,from:renamed(r.from),to:renamed(r.to),fromColumns:cols(r.from,r.fromColumns),toColumns:cols(r.to,r.toColumns)}));
  const groups=diagram.groups?.map(group=>({...group,members:group.members.map(renamed)}));
  return {...diagram,tables,refs,groups};
}
export function renameInViews(layout:AtlasLayout,old:string,next:string,fields:Map<string,string>){
  const rename=(name:string)=>name===old?next:name;
  const origins=Object.fromEntries(Object.entries(layout.origins||{}).map(([k,v])=>[k===old?next:k,v]));
  const links=Object.fromEntries(Object.entries(layout.links).map(([k,v])=>{
    const [name,col]=k.split('\0');
    return [name===old?next+(col?'\0'+(fields.get(col)||col):''):k,v];
  }));
  const views=layout.views.map(view=>({
    ...view,focus:view.focus&&rename(view.focus),
    positions:Object.fromEntries(Object.entries(view.positions).map(([k,p])=>[k==='table:'+old?'table:'+next:k,p])),
    pinned:view.pinned.map(k=>k==='table:'+old?'table:'+next:k),expanded:view.expanded.map(rename),
    groups:view.groups.map(g=>({...g,members:g.members.map(rename)}))
  }));
  return {...layout,views,links,origins};
}
