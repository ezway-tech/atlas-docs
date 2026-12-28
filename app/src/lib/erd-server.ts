import {Parser,importer,exporter} from '@dbml/core';
import {readSqlSchema} from './sql-schema';
import {dialects,separateLayout,toDbml,type Dialect,type Diagram,type DiagramIssue,type Relation,type Table} from './erd';
import {sqlLocations} from './source-targets';

// Convert the parser's cyclic object graph into data that can cross the API boundary.
function parseDbml(body:string,actionSource?:string):Diagram{
  const endings=new Map<Relation,number>();
  const tables:Table[]=[],refs:Relation[]=[],warnings:string[]=[];
  const database=new Parser().parse(body,'dbmlv2');
  const name=(schema:string|undefined,table:string)=>schema&&schema!=='public'?schema+'.'+table:table;
  const groups:NonNullable<Diagram['groups']>=[];
  for(const schema of database.schemas){
    for(const group of schema.tableGroups){
      groups.push({name:name(schema.name,group.name),members:group.tables.map(table=>name(table.schema?.name,table.name))});
    }
    for(const table of schema.tables){
      const indexes=table.indexes.map(index=>({
        columns:index.columns.map(c=>String(c.value)),unique:!!index.unique,name:index.name||undefined,pk:!!index.pk
      }));
      const pk=indexes.find(index=>index.pk)?.columns||[];
      tables.push({
        name:name(schema.name,table.name),note:table.note||undefined,line:table.token?.start?.line,endLine:table.token?.end?.line,
        columns:table.fields.map(f=>{
          const value=f.dbdefault;
          const defaultValue=value==null?undefined:value.type==='string'?"'"+String(value.value).replaceAll("'","\\'")+"'":
            value.type==='expression'?'\x60'+value.value+'\x60':String(value.value);
          return {name:f.name,type:f.type.type_name,pk:!!f.pk||pk.includes(f.name),required:!!f.not_null,
            unique:!!f.unique,increment:!!f.increment,defaultValue,line:f.token?.start?.line,note:f.note||undefined};
        }),indexes:indexes.filter(idx=>!idx.pk)
      });
    }
    for(const ref of schema.refs){
      const [left,right]=ref.endpoints;
      const [from,to]=left.relation.includes('*')||right.relation.includes('1')&&ref.token?.start&&
        body.slice(ref.token.start.offset,ref.token.end.offset).includes('-')?[left,right]:[right,left];
      const tableId=(e:typeof from)=>name(e.fields[0]?.table?.schema?.name||e.schemaName,e.tableName);
      const edge:Relation={
        cardinality:!from.relation.includes('*')?'1-1':to.relation.includes('*')?'N-N':'N-1',
        from:tableId(from),to:tableId(to),fromColumns:from.fieldNames,toColumns:to.fieldNames,
        onDelete:ref.onDelete||undefined,onUpdate:ref.onUpdate||undefined,name:ref.name||undefined,line:ref.token?.start?.line,endLine:ref.token?.end?.line};
      if(left.relation.includes('*')&&right.relation.includes('*'))warnings.push(edge.from+' <> '+edge.to);
      refs.push(edge);
      if(actionSource&&ref.token)endings.set(edge,ref.token.end.offset);
    }
  }
  const model={tables,refs,dbml:body,warnings,groups};
  if(actionSource)recoverActions(model,actionSource,endings);
  return model;
}

function lineFor(sql:string,ref:Relation){
  const clean=(value:string)=>value.toLowerCase().replace(/["\x60\[\]\s]/g,'');
  const expected=clean('foreignkey('+ref.fromColumns.join(',')+')');
  const inline=clean(ref.fromColumns[0]);
  const lines=sql.split('\n');
  let table='';
  for(let i=0;i<lines.length;i++){
    const tableMatch=lines[i].match(/(?:create|alter)\s+table\s+(?:only\s+|if\s+not\s+exists\s+)?([^\s(]+)/i);
    if(tableMatch)table=clean(tableMatch[1]);
    if(table!==clean(ref.from))continue;
    if(!/foreign\s+key|references/i.test(lines[i]))continue;
    const segment=clean(lines.slice(i,i+5).join(' ').split(';')[0]);
    if(segment.includes(expected)||segment.includes(inline)&&segment.includes('references'+clean(ref.to)+'('))return i+1;
  }
}
function locate(diagram:Diagram,sql:string){
  const positions=sqlLocations(sql);
  for(const table of diagram.tables){
    table.line=positions.get(table.name)?.line;
    for(const col of table.columns)col.line=positions.get(table.name+'\0'+col.name)?.line||table.line;
  }
  for(const ref of diagram.refs)ref.line=lineFor(sql,ref);
  return diagram;
}
function diagnostic(error:unknown){
  if(error instanceof Error)return error.message.slice(0,400);
  if(error&&typeof error==='object'&&'diags' in error){
    const diags=error.diags as {message:string}[];
    return diags?.[0]?.message?.slice(0,400)||'SQL';
  }
  return String(error).slice(0,400);
}
function dbmlIssues(error:unknown):DiagramIssue[]{
  if(error&&typeof error==='object'&&'diags' in error&&Array.isArray(error.diags)&&error.diags.length){
    return error.diags.map(d=>({message:String(d.message).slice(0,400),line:d.location?.start?.line,column:d.location?.start?.column}));
  }
  return [{message:diagnostic(error)}];
}
const blank=():Diagram=>({tables:[],refs:[],warnings:[],dbml:''});
function mapStatement(sql:string,db:Dialect){
  if(db==='sqlite')throw Error('SQLite');
  return importer.import(sql,db);
}
async function parseSql(sql:string,db:Dialect):Promise<Diagram>{
  if(db==='sqlite'){
    const parsed=await readSqlSchema(sql,true);
    if(parsed.error)throw Error(parsed.error);
    return parsed;
  }
  const body=mapStatement(sql,db);
  if(!body.trim())throw Error('CREATE TABLE');
  // These importers can omit FK actions from the intermediate DBML.
  const check=(db==='oracle'||db==='snowflake')&&/\bon\s+(?:delete|update)\b/i.test(sql);
  return parseDbml(body,check?sql:undefined);
}

// Keep delimiters inside strings, quoted identifiers and comments in their statement.
function statements(raw:string){
  const result:{text:string;line:number}[]=[];
  const tokens=/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\x60[^\x60]*\x60|\[(?:\]\]|[^\]])*\]|;|^\s*GO\s*$/gim;
  let start=0,line=1;
  const add=(end:number,next:number)=>{
    const part=raw.slice(start,end);
    const prefix=part.match(/^(?:\s|--[^\n]*|\/\*[\s\S]*?\*\/)+/)?.[0]||'';
    const sql=part.slice(prefix.length).trim();
    if(sql)result.push({text:sql,line:line+prefix.split('\n').length-1});
    line+=raw.slice(start,next).split('\n').length-1;
    start=next;
  };
  for(const token of raw.matchAll(tokens))if(token[0]===';'||token[0].trim().toUpperCase()==='GO')add(token.index!,token.index!+token[0].length);
  add(raw.length,raw.length);
  return result;
}
const idPart='(?:[a-zA-Z_][\\w$]*|"[^"]+"|\\[[^\\]]+\\]|\\x60[^\\x60]+\\x60)';
const qualified=idPart+'(?:\\.'+idPart+')*';
const alter=new RegExp('^alter\\s+table\\s+(?:only\\s+)?('+qualified+')\\s+(.+)$','is');
const unquote=(id:string)=>id.replace(/["\[\]\x60]/g,'');
const fieldOp=new RegExp('^(add|drop|rename)\\s+(?:column\\s+)?(?:if (?:not )?exists\\s+)?('+idPart+')(.*)$','is');
function recoverActions(model:Diagram,sql:string,endings:Map<Relation,number>){
  const edits=new Map<number,string[]>();
  const fk=new RegExp('foreign\\s+key\\s*\\(([^()]+)\\)\\s*references\\s+('+qualified+')\\s*\\(([^()]+)\\)([^,;)]*)','gi');
  const columns=(s:string)=>s.split(',').map(c=>unquote(c.trim()));
  const matches=(a:string[],b:string[])=>a.length===b.length&&a.every((name,i)=>name===b[i]);
  for(const {text} of statements(sql)){
    const table=text.match(new RegExp('^(?:create|alter)\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?('+qualified+')','i'));
    if(!table)continue;
    for(const [,local,target,foreign,suffix] of text.matchAll(fk)){
      const from=columns(local),to=columns(foreign);
      const ref=model.refs.find(r=>r.from===unquote(table[1])&&r.to===unquote(target)&&
        matches(r.fromColumns,from)&&matches(r.toColumns,to));
      if(!ref)continue;
      for(const [,event,action] of suffix.matchAll(/\b(delete|update)\s+(cascade|restrict|no\s+action|set\s+(?:null|default))\b/gi)){
        const value=action.toLowerCase().replace(/\s+/g,' ');
        const key=event.toLowerCase()==='delete'?'onDelete':'onUpdate';
        const end=endings.get(ref);
        if(ref[key]||!end)continue;
        ref[key]=value;
        edits.set(end,[...(edits.get(end)||[]),event.toLowerCase()+': '+value]);
      }
    }
  }
  // Patch only the relevant ref, preserving enums, comments and other DBML.
  for(const [end,settings] of [...edits].sort(([a],[b])=>b-a)){
    const before=model.dbml.slice(0,end);
    const start=before.endsWith(']')?before.slice(0,-1)+', ':before+' [';
    model.dbml=start+settings.join(', ')+']'+model.dbml.slice(end);
  }
}
async function migrations(sql:string,db:Dialect){
  const diagram=blank();
  const {tables,warnings}=diagram;
  const statementsList=statements(sql);

  for(const stmt of statementsList){
    const {text,line}=stmt;
    const skip=()=>warnings.push('L'+line+' · '+text.slice(0,110));
    const change=text.match(alter);
    const drop=text.match(new RegExp('^drop\\s+table\\s+(?:if exists\\s+)?('+qualified+')$','i'));
    if(drop){
      const name=unquote(drop[1]);
      const index=tables.findIndex(t=>t.name===name);
      if(index<0){skip();continue;}
      tables.splice(index,1);
      diagram.refs=diagram.refs.filter(r=>r.from!==name&&r.to!==name);

    }else if(change){
      const name=unquote(change[1]);
      const table=tables.find(t=>t.name===name);
      if(!table){skip();continue;}
      const operation=change[2].trim();
      if(/^add\s+(?:constraint\s+\S+\s+)?foreign\s+key/i.test(operation)){
        try{
          const parsed=await parseSql(toDdl({...diagram,dbml:toDbml(diagram)},db)+'\n'+text+';',db);
          const extra=parsed.refs.filter(r=>!diagram.refs.some(old=>old.from===r.from&&old.to===r.to&&old.fromColumns.join()===r.fromColumns.join()&&old.toColumns.join()===r.toColumns.join()));
          if(!extra.length)skip();
          diagram.refs.push(...extra.map(r=>({...r,line})));
        }catch{skip();}
        continue;
      }
      const field=operation.match(fieldOp);
      if(!field||/^(?:constraint|primary|unique|check|index|foreign|key)\b/i.test(field[2])){skip();continue;}
      const action=field[1].toLowerCase(),column=unquote(field[2]);
      if(action==='add'){
        try{
          const parsed=await parseSql('CREATE TABLE temp_erd ('+field[2]+field[3]+');',db);
          const cols=parsed.tables[0]?.columns;
          if(!cols?.length||parsed.refs.length||cols.some(c=>table.columns.some(tc=>tc.name===c.name))){skip();continue;}
          table.columns.push(...cols.map(c=>({...c,line})));
        }catch{skip();}
      }else{
        const col=table.columns.find(c=>c.name===column);
        if(!col){skip();continue;}
        const next=field[3].trim().match(new RegExp('^to\\s+('+idPart+')$','i'));
        if(action==='rename'&&!next){skip();continue;}
        if(next){
          const renamed=unquote(next[1]);
          col.name=renamed;col.line=line;
          for(const r of diagram.refs){
            if(r.from===name)r.fromColumns=r.fromColumns.map(c=>c===column?renamed:c);
            if(r.to===name)r.toColumns=r.toColumns.map(c=>c===column?renamed:c);
          }
          for(const i of table.indexes||[])i.columns=i.columns.map(c=>c===column?renamed:c);
        }else{
          table.columns=table.columns.filter(c=>c!==col);
          table.indexes=table.indexes?.filter(i=>!i.columns.includes(column));
          diagram.refs=diagram.refs.filter(r=>!(r.from===name&&r.fromColumns.includes(column)||r.to===name&&r.toColumns.includes(column)));
        }
      }
    }else if(/^create\s+table\b/i.test(text)){
      try{
        const ddl=text+';';
        const parsed=locate(await parseSql(ddl,db),ddl);
        for(const table of parsed.tables.filter(t=>!t.external)){
          if(tables.some(t=>t.name===table.name)){skip();continue;}
          table.line=line;
          for(const c of table.columns)c.line=line+(c.line||1)-1;
          tables.push(table);
        }
        diagram.refs.push(...parsed.refs.map(r=>({...r,line:line+(r.line||1)-1})));
      }catch{
        // Some importers require referenced tables to be in the same input.
        try{
          const parsed=await parseSql(toDdl({...diagram,dbml:toDbml(diagram)},db)+'\n'+text+';',db);
          const added=parsed.tables.filter(t=>!tables.some(old=>old.name===t.name));
          if(!added.length)skip();
          for(const t of added){t.line=line;for(const c of t.columns)c.line=line;tables.push(t);}
          diagram.refs.push(...parsed.refs.filter(r=>added.some(t=>t.name===r.from)).map(r=>({...r,line})));
        }catch{skip();}
      }
    }else if(!/^(begin|commit|rollback|set|insert|update|delete|create schema)\b/i.test(text))skip();
  }
  diagram.dbml=toDbml(diagram);
  return diagram;
}

function toDdl(model:Diagram,db:Dialect){
  if(db!=='sqlite'&&db!=='snowflake')return exporter.export(model.dbml,db);
  const sqlite=db==='sqlite';
  const q=(s:string)=>'"'+s.replaceAll('"','""')+'"';
  const name=(s:string)=>s.split('.').map(q).join('.');
  const list=(cols:string[])=>'('+cols.map(q).join(', ')+')';
  const ddl:string[]=[],indexes:string[]=[];
  for(const table of model.tables){
    const pk=table.columns.filter(c=>c.pk).map(c=>c.name);
    const defs=table.columns.map(c=>{
      const type=c.type.toLowerCase();
      let target=c.type;
      if(sqlite){
        if(c.increment&&(!c.pk||pk.length>1))throw Error('SQLite AUTOINCREMENT · '+table.name+'.'+c.name);
        if(c.increment||/^(?:bigint|smallint|int|serial|bigserial|int4|int8|boolean)$/.test(type))target='INTEGER';
        if(/^(?:jsonb?|uuid|bytea|nvarchar\(max\))$/.test(type))target=type==='bytea'?'BLOB':'TEXT';
      }else{
        if(/^(?:integer|int|bigint|bigserial|serial|int4|int8|smallint)$/.test(type))target='NUMBER(38,0)';
        if(/^(?:text|uuid|nvarchar\(max\))$/.test(type))target='VARCHAR';
        if(/^jsonb?$/.test(type))target='VARIANT';
      }
      let value=c.defaultValue;
      if(value?.startsWith('\x60'))value='('+value.slice(1,-1)+')';
      return [q(c.name),target,c.increment&&!sqlite&&'AUTOINCREMENT',c.pk&&pk.length===1&&'PRIMARY KEY',
        c.increment&&sqlite&&'AUTOINCREMENT',c.unique&&'UNIQUE',c.required&&'NOT NULL',value&&'DEFAULT '+value].filter(Boolean).join(' ');
    });
    if(pk.length>1)defs.push('PRIMARY KEY '+list(pk));
    for(const [n,index] of (table.indexes||[]).entries()){
      if(index.unique)defs.push('UNIQUE '+list(index.columns));
      else if(sqlite)indexes.push('CREATE INDEX '+q(index.name||table.name+'_'+n)+' ON '+name(table.name)+' '+list(index.columns)+';');
    }
    for(const r of model.refs.filter(r=>r.from===table.name&&!r.logical)){
      if(sqlite&&r.to.includes('.'))throw Error('SQLite REFERENCES · '+r.to);
      defs.push([r.name&&'CONSTRAINT '+q(r.name),'FOREIGN KEY',list(r.fromColumns),'REFERENCES',name(r.to),list(r.toColumns),
        r.onUpdate&&'ON UPDATE '+r.onUpdate.toUpperCase(),
        r.onDelete&&(sqlite||!r.onUpdate?'ON DELETE ':'DELETE ')+r.onDelete.toUpperCase()].filter(Boolean).join(' '));
    }
    ddl.push('CREATE TABLE '+name(table.name)+' (\n  '+defs.join(',\n  ')+'\n);');
  }
  return [...ddl,...indexes].join('\n\n');
}

export type DiagramResult=Diagram&{sql?:string};
type RequestData={source:string;dialect:Dialect|'auto'|'dbml';output?:Dialect;migrations?:boolean};
export async function processDiagram({source,dialect,output,migrations:sequence}:RequestData):Promise<DiagramResult>{
  try{
    if(typeof source!=='string'||!['auto','dbml',...dialects].includes(dialect)||output&&!dialects.includes(output))throw Error('SQL');
    if(dialect==='dbml'){
      const {body}=separateLayout(source);
      const model=body?parseDbml(body):blank();
      if(output){
        if(!model.tables.length)throw Error('DBML');
        if(output==='snowflake'&&model.tables.some(t=>t.indexes?.some(i=>!i.unique)))model.warnings.push('Snowflake · INDEX');
        if(/\b(?:TablePartial|check|enum)\b/i.test(body))model.warnings.push('CHECK / ENUM / TablePartial');
        const sql=toDdl(model,output);
        const specific:Record<string,Dialect[]>={
          jsonb:['postgres'],bytea:['postgres'],serial:['postgres'],bigserial:['postgres'],uuid:['postgres'],
          datetime2:['mssql'],uniqueidentifier:['mssql'],varchar2:['oracle'],variant:['snowflake'],number:['oracle','snowflake'],
          unsigned:['mysql'],mediumint:['mysql'],longtext:['mysql']
        };
        for(const table of model.tables){
          for(const column of table.columns){
            const type=column.type.toLowerCase();
            if(Object.entries(specific).some(([key,targets])=>type.split(/[^a-z0-9_]+/).includes(key)&&!targets.includes(output))){
              model.warnings.push(table.name+'.'+column.name+' · '+column.type+' → '+output);
            }
          }
        }
        for(const ref of model.refs){
          for(const action of ['onDelete','onUpdate'] as const){
            const value=ref[action];
            if(value&&!sql.toLowerCase().includes(action.slice(2).toLowerCase()+' '+value.toLowerCase())){
              model.warnings.push(ref.from+' → '+ref.to+' · ON '+action.slice(2).toUpperCase()+' '+value.toUpperCase());
            }
          }
        }
        return {...model,sql};
      }
      return model;
    }
    if(!source.trim())return blank();
    const ordered=statements(source);
    const candidates=dialect==='auto'?(/\bautoincrement\b|\bpragma\b/i.test(source)?['sqlite' as const]:
      /\bidentity\s*\(|\[dbo\]|^GO\s*$/im.test(source)?['mssql' as const]:
      /\baut[o]_increment\b|ENGINE\s*=|\x60/.test(source)?['mysql' as const,'postgres' as const]:dialects):[dialect];
    let last='';
    for(const db of candidates){
      if(!dialects.includes(db))throw Error('SQL');
      try{
        const needsReplay=sequence||ordered.some(s=>/^drop\s+table|^alter\s+table\s+\S+\s+(?:add\s+(?!constraint\b|foreign\s+key|primary\s+key|unique\b)|drop|rename)/i.test(s.text));
        if(needsReplay){
          const result=await migrations(source,db);
          if(!result.tables.length&&result.warnings.length&&dialect==='auto')continue;
          return result;
        }
        const result=locate(await parseSql(source,db),source);
        for(const stmt of ordered){
          if(!/^(?:create\s+(?:table|(?:unique\s+)?index|schema)|alter\s+table\s+(?:only\s+)?\S+\s+add\s+(?:constraint\s+\S+\s+)?(?:primary|foreign|unique)|begin|commit|insert|update|delete|set)\b/i.test(stmt.text)){
            result.warnings.push('L'+stmt.line+' · '+stmt.text.slice(0,100));
          }
        }
        if((source.match(/\breferences\s+/gi)?.length||0)>result.refs.length)result.warnings.push('REFERENCES');
        if(/\b(?:check\s*\(|generated\s+always|trigger|partition by)\b/i.test(source))result.warnings.push('CHECK / GENERATED / TRIGGER / PARTITION');
        return result;
      }catch(e){last||=diagnostic(e);}
    }
    if(dialect==='auto'){
      const fallback=await readSqlSchema(source);
      if(fallback.tables.length)return locate({...fallback,warnings:[...fallback.warnings,'node-sql-parser']},source);
    }
    return {...blank(),error:last||'CREATE TABLE'};
  }catch(e){return {...blank(),error:diagnostic(e),issues:dialect==='dbml'?dbmlIssues(e):undefined};}
}
