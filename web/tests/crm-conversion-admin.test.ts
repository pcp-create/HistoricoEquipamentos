import {test} from 'node:test';
import assert from 'node:assert/strict';
import {continueConversion} from '../lib/crm/conversion';
test('only the initiator or active admin can resume the same submission; retries still require confirmation',async()=>{
 const g=globalThis as any,previous=g.historyPool;
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const link={id,submission_id:id,proposal_id:id,actor:'owner',state:'ready',document:{type:'4',items:[]}};
 const audits:any[]=[];let calls=0;
 const query=async(sql:string,args:any[]=[])=>{
  if(sql.startsWith('SELECT l.*'))return {rows:[link]};
  if(sql.startsWith('SELECT role'))return {rows:args[0]==='admin'?[{role:'admin'}]:args[0]==='manager'?[{role:'manager'}]:[]};
  if(sql.startsWith('INSERT INTO crm_events')){audits.push(args);return {rows:[]};}
  if(sql.startsWith('SELECT state FROM crm_proposal_workflows'))return {rows:[{state:'sent'}]};
  if(sql.startsWith('SELECT email,phone'))return {rows:[{email:'warehouse',phone:'123'}]};
  if(sql.startsWith('SELECT state,order_id'))return {rows:[{state:'ready'}]};
  if(sql.startsWith('SELECT state,m8_id'))return {rows:[]};
  if(sql.startsWith('UPDATE crm_order_links')||['BEGIN READ WRITE','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
  throw new Error('Unexpected query: '+sql);
 };
 g.historyPool={query,connect:async()=>({query,release(){}})};
 const resume=async(actor:string,key:string)=>{assert.equal(actor,'owner');assert.equal(key,id);calls++;return {state:'ready'};};
 const deps:any={prices:async()=>({approved:true}),advance:resume,retry:resume,prepare:resume};
 try{
  for(const actor of ['other','manager','disabled-admin'])await assert.rejects(continueConversion({id,action:'advance'},actor,deps),/administrador/);
  assert.equal(calls,0);
  await continueConversion({id,action:'advance'},'admin',deps);
  assert.equal(audits[0][1],'admin');assert.equal(JSON.parse(audits[0][2]).initiatedBy,'owner');
  await continueConversion({id,action:'advance'},'owner',deps);
  await assert.rejects(continueConversion({id,action:'retry'},'admin',deps),/Confira o resultado/);
  assert.equal(calls,2);
  await continueConversion({id,action:'retry',confirmed:true},'admin',deps);
  link.state='preparing';await continueConversion({id,action:'advance'},'admin',deps);
  assert.equal(calls,4);
 }finally{g.historyPool=previous;}
});
