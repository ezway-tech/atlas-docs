import {toDbml,type Diagram,type Relation,type Table} from './erd';

type Identifier={column?:string|{expr?:{value?:string}}};
type Target={db?:string;table:string};
type Definition={
  column?:Identifier; definition?:Identifier[]|{dataType:string;length?:number;scale?:number};
  primary_key?:string;unique?:string;nullable?:{type:string};auto_increment?:string;
  default_val?:{value?:{type?:string;value?:string|number}};
  constraint_type?:string;constraint?:string;
  reference_definition?:{table:Target[];definition:Identifier[];on_action?:{type:string;value:{value:string}}[]};
};
type Statement={type:string;keyword:string;table:Target[];create_definitions?:Definition[];expr?:{action:string;create_definitions?:Definition}[]};
function name(id?:Identifier){
  return typeof id?.column==='string'?id.column:id?.column?.expr?.value||'';
}
function qualified(t:Target){return t.db?t.db+'.'+t.table:t.table}

export function schemaFromAst(statements:Statement[]):Diagram{
  const tables:Table[]=[],refs:Relation[]=[],warnings:string[]=[];
  for(const item of statements){
    if(item.keyword!=='table'||!item.table?.[0])continue;
    const tableName=qualified(item.table[0]);
    let table=tables.find(t=>t.name===tableName);
    let defs:Definition[]=[];
    if(item.type==='create'){
      table={name:tableName,columns:[],indexes:[]};
      tables.push(table);
      defs=item.create_definitions||[];
    }else if(item.type==='alter'&&table){
      for(const part of item.expr||[]){
        if(part.action==='add'&&part.create_definitions)defs.push(part.create_definitions);
        else warnings.push('ALTER '+tableName+' '+part.action);
      }
    }else continue;
    for(const def of defs){
      const col=name(def.column);
      const fields=Array.isArray(def.definition)?def.definition.map(name):[];
      const key=def.constraint_type?.toUpperCase();
      if(col&&def.definition&&!Array.isArray(def.definition)){
        const dt=def.definition;
        const value=def.default_val?.value;
        table.columns.push({
          name:col,type:dt.dataType+(dt.length!=null?'('+[dt.length,dt.scale].filter(n=>n!=null).join(',')+')':''),
          pk:!!def.primary_key,required:def.nullable?.type==='not null',unique:!!def.unique,increment:!!def.auto_increment,
          defaultValue:value?.value!=null?(value.type?.includes('string')?"'"+String(value.value).replaceAll("'","''")+"'":String(value.value)):undefined
        });
      }
      if(key==='PRIMARY KEY')for(const c of table.columns)if(fields.includes(c.name))c.pk=true;
      if(key==='UNIQUE')table.indexes!.push({columns:fields,unique:true});
      const ref=def.reference_definition;
      if(!ref?.table?.[0])continue;
      const action=(type:string)=>ref.on_action?.find(a=>a.type.toLowerCase()===type)?.value.value;
      refs.push({from:tableName,to:qualified(ref.table[0]),fromColumns:col?[col]:fields,
        toColumns:ref.definition?.map(name)||[],name:def.constraint||undefined,onDelete:action('on delete'),onUpdate:action('on update')});
    }
  }
  for(const ref of refs){
    const target=tables.find(t=>t.name===ref.to);
    if(target&&!ref.toColumns.length)ref.toColumns=target.columns.filter(c=>c.pk).map(c=>c.name);
    if(!target){
      warnings.push(ref.to);
      tables.push({name:ref.to,external:true,columns:ref.toColumns.map(name=>({name,type:'',pk:true}))});
    }
  }
  return {tables,refs,warnings,dbml:toDbml({tables,refs})};
}

// SQLite and standalone Markdown previews without the Atlas API.
export async function readSqlSchema(sql:string,sqlite=false):Promise<Diagram>{
  const empty={tables:[],refs:[],dbml:'',warnings:[]};
  if(!/create\s+table/i.test(sql))return empty;
  const mod=await import('node-sql-parser');
  const parser=new (mod.Parser||mod.default.Parser)();
  let last='';
  for(const database of sqlite?['Sqlite']:['Postgresql','MySQL','Sqlite']){
    try{
      const ast=parser.astify(sql,{database});
      return schemaFromAst((Array.isArray(ast)?ast:[ast]) as unknown as Statement[]);
    }catch(e){last=String(e).slice(0,300);}
  }
  return {...empty,error:last};
}
