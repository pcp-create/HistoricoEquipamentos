import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reportTaskStage} from '../lib/tasks/report-stage';
import {taskStageColumns,taskStageBoardColumns} from '../lib/tasks/kanban';
test('existing review tasks retain their action as stage, independently of their OS',()=>{
 const tasks=['Efetuar Fechamento','Gerar Orçamento','Verificação'].map(action_name=>({source_key:'manual:order-report-task:1',order_id:15683,action_name}));
 for(const task of tasks){
  assert.equal(reportTaskStage(task),task.action_name);
  assert.equal(taskStageColumns(task)[0][1],task.action_name);
 }
 assert.equal(taskStageBoardColumns(tasks).filter(([key])=>key.startsWith('report:')).length,3);
 assert.equal(reportTaskStage({...tasks[0],process_managed:true}),null);
 assert.equal(reportTaskStage({...tasks[0],processes:[{kind:'opportunity'}]}),null);
 assert.equal(reportTaskStage({source_key:'manual:order-report-task:1'}),null);
 assert.equal(reportTaskStage({source_key:'manual:task',action_name:'Fechar'}),null);
});
