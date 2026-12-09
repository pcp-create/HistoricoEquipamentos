import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {salesMapLocations} from '../lib/sales-projection/map';
import {salesMapGroups,salesOrderMapKey,salesMapStatusGroups} from '../lib/sales-projection/map-model';
import {addressIdentity} from '../lib/service-scheduling/map-model';
import type {Detail} from '../lib/sales-projection/model';
const row=(id:string,owner:string,source=1):Detail=>({id,company:1,kind:'salesPending',name:'Cliente',date:'2026-12-10',amount:100,fields:{flowOwner:owner,sourceCompany:source}});
test('same-location orders remain separated by responsibility and source establishment',()=>{
 const rows=[row('1','Planejamento'),row('1','Compras',29164),row('2','Planejamento')];
 assert.notEqual(salesOrderMapKey(rows[0]),salesOrderMapKey(rows[1]));
 const grouped=salesMapGroups(rows.map(row=>({row})));
 assert.deepEqual(grouped.map(([name,items])=>[name,items.length]),[['Compras',1],['Planejamento',2]]);
});
test('sales locations use order delivery selection, invalidate stale positions and keep ambiguous addresses unmapped',async()=>{
 const address:any={person_id:'10',address_id:'100',address_type:'Entrega',street:'Rua A',number:'20',city:'Rio do Sul',state:'SC',latitude:-27,longitude:-49,precision:'address'};
 address.address_hash=createHash('sha256').update(addressIdentity(address)).digest('hex');
 const changed={...address,person_id:'11',street:'Rua mudou'};
 const ambiguous=[{...address,person_id:'12'},{...address,person_id:'12',address_id:'101'}];
 const queries:any[]=[];
 const db={query:async(sql:string,args:any[])=>{queries.push(args);return {rows:sql.includes('jsonb_to_recordset')?[
 {company_id:29164,id:'1',person_id:'10',delivery_id:'100'},
 {company_id:1,id:'2',person_id:'11',delivery_id:'100'},
 {company_id:1,id:'3',person_id:'12'},
 ]:[address,changed,...ambiguous]};}};
 const result=await salesMapLocations([row('1','Compras',29164),row('2','Comercial'),row('3','Planejamento')],db);
 assert.equal(result[0].key,'29164:1');assert.equal(result[0].latitude,-27);
 assert.equal(result[1].latitude,null);assert.match(result[1].reason,/sem localização/);
 assert.equal(result[2].latitude,null);assert.match(result[2].reason,/Selecione/);
 assert.equal(JSON.parse(queries[0][0])[0].company,29164);
});

test('map keeps different programming statuses distinct even under the same owner',()=>{
 const a=row('1','Planejamento'),b=row('2','Planejamento'),c=row('3','Planejamento');
 a.programming={status:'executing',label:'Em execução'};b.programming={status:'scheduled',label:'Programado'};
 const groups=salesMapStatusGroups([a,b,c].map(row=>({row})));
 assert.equal(groups.length,3);assert.ok(groups.every(([,items])=>items.length===1));
});
