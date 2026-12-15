import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationPlanner} from '../lib/service-scheduling/operation-planner';
test('automatic creator is never used as task assignee; dispatcher and acting user provide valid fallback',async()=>{
 let dispatcher:string|null='planner@example.com';
 const db={query:async(sql:string,args:any[])=>({rows:sql.includes('operation_events')?(dispatcher?[{actor:dispatcher}]:[]):['planner@example.com','actor@example.com'].includes(args[0])?[{email:args[0]}]:[]})};
 assert.equal(await operationPlanner(db,'op',['Sistema · Entrada automática'],'actor@example.com'),'planner@example.com');
 dispatcher=null;assert.equal(await operationPlanner(db,'op',['Sistema · Entrada automática'],'actor@example.com'),'actor@example.com');
 await assert.rejects(()=>operationPlanner(db,'op',['Sistema'],'unknown'),/responsável ativo/);
});
