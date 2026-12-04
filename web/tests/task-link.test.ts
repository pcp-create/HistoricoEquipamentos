import test from 'node:test';
import assert from 'node:assert/strict';
import {taskIdFromLink} from '../lib/tasks/task-link';
test('task drawer recognizes local task links and ignores navigation or external links',()=>{
 const base='https://rjcompressores.app/crm';
 for(const href of ['/tarefas?task=1777','https://rjcompressores.app/tarefas/?task=1777'])assert.equal(taskIdFromLink(href,base),'1777');
 for(const href of ['/tarefas','/tarefas?task=abc','/tarefas?task=0','https://external.test/tarefas?task=1777','/crm?task=1777'])assert.equal(taskIdFromLink(href,base),null);
});
