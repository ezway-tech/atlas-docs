import assert from 'node:assert/strict';
import {loadTs} from '../helpers/load-ts.mjs';
const {processDiagram}=await loadTs('src/lib/erd-server.ts');
const {relationEnds,designFile,defaultLayout,separateLayout,toDbml,dialects,joinQuery,differences}=await loadTs('src/lib/erd.ts');
const read=async(source,dialect='auto',output,migrations=false)=>{
  const result=await processDiagram({source,dialect,output,migrations});
  assert.ok(!result.error,result.error);
  return result;
};
const sql=[
 'CREATE TABLE users (id INT PRIMARY KEY);',
 'CREATE TABLE orders (id INT PRIMARY KEY, user_id INT NOT NULL, amount INT);',
 'ALTER TABLE orders ADD CONSTRAINT fk_buyer FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;'
].join('\n');
const sample=await read(sql,'postgres');
assert.equal(sample.refs.length,1);
assert.equal(sample.refs[0].line,3);
assert.deepEqual(sample.refs[0].fromColumns,['user_id']);
assert.equal(sample.refs[0].onDelete.toUpperCase(),'CASCADE');
const schema=await read('CREATE TABLE east.users (id INTEGER PRIMARY KEY); CREATE TABLE west.users (id INTEGER PRIMARY KEY); CREATE TABLE west.orders (owner_id INT REFERENCES east.users(id));','postgres');
assert.deepEqual(schema.tables.map(t=>t.name).sort(),['east.users','west.orders','west.users']);
assert.equal(schema.refs[0].to,'east.users');
for(const [op,cardinality] of [['>','N-1'],['<','N-1'],['-','1-1'],['<>','N-N']]){
  const model=await read('Table a {\n id int [pk]\n}\nTable b {\n id int [pk]\n}\nRef: a.id '+op+' b.id','dbml');
  assert.equal(model.refs[0].cardinality,cardinality);
  assert.equal(model.refs[0].from,op==='<'?'b':'a');
  assert.equal((await read(toDbml(model),'dbml')).refs[0].cardinality,cardinality);
}
const requiredEnds=relationEnds(sample.refs[0],sample.tables.find(table=>table.name==='orders'));
assert.equal(requiredEnds.from,'0..*');
assert.equal(requiredEnds.to,'1');
assert.equal(relationEnds(sample.refs[0],undefined).to,'0..1');
const manyEnds=relationEnds({...sample.refs[0],cardinality:'N-N'},undefined,{[requiredEnds.key+'from']:true});
assert.equal(manyEnds.from,'1..*');
assert.equal(manyEnds.to,'0..*');
const composite=await read('CREATE TABLE parent (x INT,y INT,PRIMARY KEY(x,y)); CREATE TABLE child (a INT,b INT, FOREIGN KEY (a,b) REFERENCES parent(x,y));','postgres');
assert.equal(composite.refs.length,1);
assert.deepEqual(composite.refs[0].toColumns,['x','y']);
assert.match(joinQuery(composite.refs,'child','parent','postgres'),/ AND /);
const layout=defaultLayout();
layout.views[0].positions['table:orders']={x:123,y:456};
layout.views[0].pinned.push('table:orders');
layout.views[0].groups=[{name:'Sales',members:['orders','users'],closed:true}];
layout.logical.push({logical:true,from:'orders',to:'users',fromColumns:['amount'],toColumns:['id']});
const raw=designFile(sample.dbml,layout);
assert.deepEqual(separateLayout(raw).layout,layout);
assert.throws(()=>separateLayout(designFile(sample.dbml,{...layout,views:[]})),/layout/);
assert.equal((await read(raw,'dbml')).refs.length,1);
const edited=await read(toDbml(composite),'dbml');
assert.equal(edited.tables[0].columns.filter(c=>c.pk).length,2);
for(const output of dialects){
  const exported=await read(raw,'dbml',output);
  assert.match(exported.sql,/CREATE TABLE/i,output);
  if(output==='sqlite'){
    const {DatabaseSync}=await import('node:sqlite');
    const sqlite=new DatabaseSync(':memory:');
    try{
      sqlite.exec(exported.sql);
      const fk=sqlite.prepare('PRAGMA foreign_key_list(orders)').get();
      assert.equal(fk.table,'users');
      assert.equal(fk.from,'user_id');
      assert.equal(fk.to,'id');
      assert.equal(fk.on_delete,'CASCADE');
    }finally{sqlite.close();}
  }
  const again=await read(exported.sql,output);
  assert.equal(again.tables.length,2,output);
  assert.equal(again.refs.length,1,output);
  assert.deepEqual(again.refs[0].fromColumns,['user_id'],output);
  assert.equal(again.refs[0].to,'users',output);
  assert.equal(again.refs[0].onDelete?.toUpperCase(),'CASCADE',output);
  assert.equal((await read(again.dbml,'dbml')).refs[0].onDelete?.toUpperCase(),'CASCADE',output);
  const buyer=again.tables.find(t=>t.name==='orders').columns.find(c=>c.name==='user_id');
  assert.ok(buyer.required,output);
  assert.match(buyer.type,output==='snowflake'?/^number/i:/^int/i,output);
  assert.ok(again.tables.find(t=>t.name==='users').columns[0].pk,output);
}
const unsupported=await read('Table items {\n id int [pk]\n data jsonb\n}','dbml','mysql');
assert.ok(unsupported.warnings.some(w=>w.includes('items.data')));
const migrated=await read(sql+'\nALTER TABLE orders ADD COLUMN comment_txt TEXT;\nALTER TABLE orders DROP COLUMN amount;\nALTER TABLE users ADD CHECK(id>0);','postgres',undefined,true);
assert.equal(migrated.refs.length,1);
assert.ok(migrated.tables[1].columns.some(c=>c.name==='comment_txt'));
assert.ok(migrated.warnings.some(w=>w.includes('CHECK')));
assert.ok(differences(sample,migrated).some(c=>c.name==='orders.amount'&&c.risk));
console.log('ERD · 6 dialects, foreign keys, layouts, migrations and diff passed');

const grouped=await read('Table item {\n id integer [pk]\n}\nTableGroup catalog {\n item\n}', 'dbml');
assert.deepEqual(grouped.groups,[{name:'catalog',members:['item']}]);
assert.equal(grouped.tables[0].endLine,3);
assert.deepEqual((await read(toDbml(grouped),'dbml')).groups,grouped.groups);

const invalid=await processDiagram({source:'Table a {\nmissing\n}\nTable b {\nmissing\n}\nTable c {\nmissing\n}',dialect:'dbml'});
assert.equal(invalid.issues.length,3);
assert.deepEqual(invalid.issues.map(issue=>issue.line),[2,5,8]);
