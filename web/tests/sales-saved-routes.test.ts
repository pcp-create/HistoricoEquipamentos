import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {routeDocument,saveRoute,savedRoutes} from '../lib/sales-projection/saved-routes';
const body={name:'Viagem Oeste',vehicle:'truck',roundTrip:true,stops:[{key:'1:1',label:'OS-1',latitude:-27,longitude:-49},{key:'hotel',label:'Hotel',latitude:-28,longitude:-50}]};
test('saved routes persist ordered stops and return option with ownership and version protection',async()=>{
 const pg=new PGlite();await pg.exec(readFileSync('sql/147_sales_saved_routes.sql','utf8'));
 const client={query:(sql:string,args?:any[])=>pg.query(sql,args),release(){}};
 const db={...client,connect:async()=>client};
 try{
  const created=await saveRoute(body,'alice',db);
  assert.equal(created.document.roundTrip,true);assert.equal(created.document.vehicle,'truck');assert.deepEqual(created.document.stops.map((s:any)=>s.label),['OS-1','Hotel']);
  assert.equal((await savedRoutes('alice',db)).length,1);assert.equal((await savedRoutes('bob',db)).length,1);assert.equal((await savedRoutes('bob',db))[0].canEdit,false);assert.equal((await savedRoutes('alice',db))[0].canEdit,true);assert.equal((await savedRoutes('bob',db))[0].creator,'alice');
  await assert.rejects(()=>saveRoute({...body,id:created.id,version:1},'bob',db),/não está disponível/);
  const updated=await saveRoute({...body,name:'Nova viagem',id:created.id,version:1,stops:[...body.stops].reverse()},'alice',db);
  assert.equal(updated.version,2);assert.equal(updated.document.stops[0].label,'Hotel');
  await assert.rejects(()=>saveRoute({...body,id:created.id,version:1},'alice',db),/alterada/);
  assert.equal((await savedRoutes('alice',db))[0].name,'Nova viagem');
 }finally{await pg.close();}
});
test('saved route validation rejects invalid coordinates and oversized or duplicate stops',()=>{
 assert.throws(()=>routeDocument({...body,name:' '}));
 assert.throws(()=>routeDocument({...body,stops:[body.stops[0],body.stops[0]]}));
 assert.throws(()=>routeDocument({...body,stops:[body.stops[0],{...body.stops[1],latitude:NaN}]}));
 assert.throws(()=>routeDocument({...body,stops:Array(11).fill(body.stops[0])}));
 assert.equal(routeDocument(body).document.stops[0].custom,true);
 assert.equal(routeDocument({...body,vehicle:undefined}).document.vehicle,'car');
 assert.throws(()=>routeDocument({...body,vehicle:'bus'}));
});
