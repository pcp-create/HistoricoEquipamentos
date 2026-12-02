import {test} from 'node:test';
import assert from 'node:assert/strict';
import {claimNotifications} from '../lib/tasks/notifications';
test('visit assignment messages include current scheduled time, receiver and phone for owner and follower without affecting unrelated tasks',async()=>{
 const g=globalThis as any,previous=g.historyPool;
 const base={id:1,task_id:2846,kind:'assignment',task_version:1,recipient:'seller',assigned_to:'seller',followers:['manager'],recipient_role:'user',enabled:true,phone:'5547999999999',status:'not_started',current_assignment:true,source_key:'visit:1',title:'Realizar visita — Cliente',assignee_name:'Marcelo',origin:'Visita comercial',equipment_name:'Visita comercial',customer:'Cliente'};
 let visit:any={scheduled_at:'2026-12-04T16:30:00Z',contact:'Nei',phone:'(49) 99144-6025'},rows:any[]=[base,{...base,id:2,recipient:'manager'}],queries=0;
 const query=async(sql:string)=>{if(sql.startsWith('SELECT to_jsonb(t)'))return {rows};if(sql.includes('FROM web_sales_visit_tasks')){queries++;return {rows:visit?[visit]:[]};}return {rows:[]};};
 g.historyPool={connect:async()=>({query,release(){}})};
 try{
 const notices=await claimNotifications('https://example.test');assert.equal(notices.length,2);for(const n of notices){assert.match(n.text,/Visita agendada para: 04\/12\/2026, 13:30:00 \(Brasília\)/);assert.match(n.text,/Quem receberá a visita: Nei/);assert.match(n.text,/Contato: \(49\) 99144-6025/);assert.match(n.text,/tarefas\?task=2846/);}
 visit={scheduled_at:'2026-12-07T12:00:00Z',contact:'',phone:null};rows=[base];const changed=(await claimNotifications('https://example.test'))[0];assert.match(changed.text,/07\/12\/2026, 09:00:00/);assert.match(changed.text,/Quem receberá a visita: Não informado/);assert.match(changed.text,/Contato: Não informado/);
 queries=0;rows=[{...base,source_key:'manual:other'}];const other=(await claimNotifications('https://example.test'))[0];assert.equal(queries,0);assert.doesNotMatch(other.text,/Visita agendada|Quem receberá/);
 rows=[{...base,recipient:'outsider'}];assert.equal((await claimNotifications('https://example.test')).length,0);
 }finally{g.historyPool=previous;}
});
