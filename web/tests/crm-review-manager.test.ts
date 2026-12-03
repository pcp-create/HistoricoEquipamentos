import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isReviewManager} from '../lib/crm/review-admin';

test('review management uses active manager/admin accounts and recognized management titles',async()=>{
 for(const [account,allowed] of [
  [{enabled:true,role:'admin'},true],
  [{enabled:true,role:'manager'},true],
  [{enabled:true,role:'user',job_titles:['Gestor Comercial']},true],
  [{enabled:true,role:'user',job_title:'Coordenadora Comercial'},true],
  [{enabled:false,role:'manager'},false],
  [{enabled:true,role:'user',job_title:'Vendedor'},false],
  [undefined,false],
 ] as const){
  const db={query:async(sql:string,values:any[])=>{assert.match(sql,/enabled=true/);assert.deepEqual(values,['actor']);return {rows:account?[account]:[]};}};
  assert.equal(await isReviewManager(db,'actor'),allowed);
 }
});
