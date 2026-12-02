import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposalReviewTask,manuallyCompletableTask} from '../lib/tasks/completion-policy';
test('proposal review tasks cannot be completed manually while the review is active',()=>{
 const task={source_key:'manual:crm-review:proposal:revision',source_status:'Aguardando revisão'};
 assert.equal(proposalReviewTask(task),true);
 assert.equal(manuallyCompletableTask(task),false);
 assert.equal(manuallyCompletableTask({...task,source_status:'Proposta revisada'}),true);
 assert.equal(manuallyCompletableTask({...task,source_status:'Aguardando separação de peças'}),true);
 assert.equal(manuallyCompletableTask({source_key:'manual:normal'}),true);
 assert.equal(manuallyCompletableTask({source_key:'manual:schedule-operation:1'}),false);
});
