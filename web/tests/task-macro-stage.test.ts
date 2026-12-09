import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskMacroStage, taskMacroColumns, taskStageColumns, taskStageBoardColumns} from '../lib/tasks/kanban';

test('same visit task advances through opportunity, proposal and OS macro stages',()=>{
 const task = {source_key:'manual:visit:visit-id',processes:[{kind:'visit'}]};
 assert.equal(taskMacroStage(task),'visit');
 task.processes.push({kind:'opportunity'});
 assert.equal(taskMacroStage(task),'opportunity');
 task.processes.push({kind:'proposal'});
 assert.equal(taskMacroStage(task),'proposal');
 assert.equal(taskMacroStage({...task,order_id:15683}),'order');
 assert.equal(taskMacroStage({...task,source_status:'OS 15683: Compras · OS 15684: Planejamento'}),'order');
});
test('native OSs and commercial source fallbacks retain their macro stage',()=>{
 assert.equal(taskMacroStage({source_key:'manual:schedule-operation:op'}),'order');
 assert.equal(taskMacroStage({source_key:'manual:crm-review:proposal:review'}),'proposal');
 assert.equal(taskMacroStage({source_key:'manual:crm-opportunity:op'}),'opportunity');
});
test('manual stages and tasks without stages share the manual column',()=>{
 assert.equal(taskMacroStage({source_key:'manual:task'}),'manual');
 assert.equal(taskMacroStage({}),'manual');
 assert.deepEqual(taskMacroColumns.map(([id])=>id),['visit','opportunity','proposal','order','manual']);
});

test('OS columns follow live flow statuses and deduplicate shared statuses',()=>{
 const task={processes:[{kind:'order'}],order_flows:[{id:'19',name:'19 - OS FATURADA'},{id:'22',name:'22 - FALTANDO PEÇAS'},{id:'19',name:'19 - OS FATURADA'}]};
 assert.deepEqual(taskStageColumns(task),[['order:19','OS · 19 - OS FATURADA'],['order:22','OS · 22 - FALTANDO PEÇAS']]);
 assert.equal(taskStageBoardColumns([task,task]).filter(([key])=>key.startsWith('order:')).length,2);
 assert.equal(taskStageBoardColumns([task]).some(([key])=>key==='order'),false);
});

 test('report-generated opportunity keeps origin OS out of current macro stage',()=>{assert.equal(taskMacroStage({order_id:'10',source_key:'manual:order-report-task:1',processes:[{kind:'opportunity'}]}),'opportunity');assert.equal(taskMacroStage({order_id:'10',source_key:'manual:order-report-task:1',processes:[{kind:'opportunity'},{kind:'proposal'}]}),'proposal');assert.equal(taskMacroStage({order_id:'20',source_key:'manual:order-report-task:1',processes:[{kind:'opportunity'},{kind:'order'}]}),'order');});
