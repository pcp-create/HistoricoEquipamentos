import test from 'node:test';
import assert from 'node:assert/strict';
import {cancelProposal} from '../lib/crm/proposal-review-store';
const id='20000000-0000-4000-8000-000000000001';
test('proposal cancellation requires a justification and records it with the actor',async()=>{
 for(const reason of [undefined,'','   ','a'.repeat(4001)])await assert.rejects(cancelProposal({id,version:1,reason},'actor@test.com'),/Justificativa/);
 const state=globalThis as any,previous=state.historyPool,events:any[]=[];
 const client={query:async(sql:string,args:any[])=>{
  if(sql.startsWith('SELECT p.*'))return {rows:[{id,version:1,status:'pending',opportunity_id:'10000000-0000-4000-8000-000000000001'}]};
  if(sql.startsWith('UPDATE crm_proposals'))return {rows:[{version:2}]};
  if(sql.startsWith('INSERT INTO crm_events'))events.push(args);
  return {rows:[]};
 },release(){}};
 state.historyPool={connect:async()=>client};
 try{assert.deepEqual(await cancelProposal({id,version:1,reason:'  Cliente desistiu da compra.  '},'actor@test.com'),{version:2});assert.equal(events.length,1);assert.equal(events[0][2],'actor@test.com');assert.deepEqual(JSON.parse(events[0][3]),{reason:'Cliente desistiu da compra.'});}finally{state.historyPool=previous;}
});
