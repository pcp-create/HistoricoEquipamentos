import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskCompletionAccess} from '../lib/tasks/completion-policy';
test('completion follows current assignee, with confirmed manager/admin exceptions',()=>{
 const task={assigned_to:'owner@example.com'};
 assert.deepEqual(taskCompletionAccess(task,'OWNER@example.com',{role:'user',enabled:true}),{canComplete:true,requiresCompletionConfirmation:false});
 assert.equal(taskCompletionAccess(task,'creator@example.com',{role:'user',enabled:true}).canComplete,false);
 for(const role of ['admin','manager']){
  assert.deepEqual(taskCompletionAccess(task,'other@example.com',{role,enabled:true}),{canComplete:true,requiresCompletionConfirmation:true});
  assert.equal(taskCompletionAccess(task,'other@example.com',{role,enabled:false}).canComplete,false);
 }
 assert.equal(taskCompletionAccess({assigned_to:null},'other',{role:'user',enabled:true}).canComplete,false);
});
import {updateTask} from '../lib/tasks/store';
test('server rejects completion by another user and requires current-assignee confirmation from managers',async()=>{
 let role='user';const statements:string[]=[];
 const task={id:'42',version:1,assigned_to:'owner@example.com',source_key:'manual:schedule-operation:test',status:'in_progress'};
 const c:any={query:async(sql:string)=>{statements.push(sql);if(sql.includes('FROM web_tasks'))return {rows:[task]};if(sql.includes('FROM web_user_access'))return {rows:[{role,enabled:true}]};return {rows:[]};}};
 const body={id:'42',version:1,action:'move',column:'completed'};
 await assert.rejects(updateTask(body,{email:'other@example.com'} as any,c),/Somente o responsável/);
 role='manager';
 await assert.rejects(updateTask(body,{email:'other@example.com'} as any,c),/Confirme a conclusão/);
 await assert.rejects(updateTask({...body,confirmedAssignee:'previous@example.com'},{email:'other@example.com'} as any,c),/Confirme a conclusão/);
 // Valid confirmation passes the ownership gate; automatic operation tasks still cannot be closed manually.
 await assert.rejects(updateTask({...body,confirmedAssignee:task.assigned_to},{email:'other@example.com'} as any,c),/concluídas automaticamente/);
 assert.equal(statements.some(sql=>sql.startsWith('UPDATE')),false);
});
test('server blocks manual completion of opportunity tasks even for an administrator',async()=>{
 const statements:string[]=[];
 const task={id:'96',version:1,assigned_to:'admin',source_key:'manual:crm-opportunity:00000000-0000-4000-8000-000000000001',status:'in_progress'};
 const c:any={query:async(sql:string)=>{statements.push(sql);if(sql.includes('FROM web_tasks'))return {rows:[task]};if(sql.includes('FROM web_user_access'))return {rows:[{role:'admin',enabled:true}]};return {rows:[]};}};
 await assert.rejects(updateTask({id:'96',version:1,action:'move',column:'completed'},{email:'admin'} as any,c),/não pode ser concluída manualmente/);
 assert.equal(statements.some(sql=>sql.startsWith('UPDATE')),false);
});
