import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskProcessLinks} from '../lib/tasks/process-link';
test('link follows visit, opportunity, proposal and generated OS without duplicate proposal links',()=>{
 const task:any={source_key:'manual:visit:v',processes:[{kind:'visit',id:'v',href:'/visitas'}]};
 assert.equal(taskProcessLinks(task)[0].href,'/visitas?visit=v');
 task.processes.push({kind:'opportunity',id:'o',href:'/crm?opportunity=o'});
 assert.equal(taskProcessLinks(task)[0].href,'/crm?opportunity=o');
 task.processes.push({kind:'proposal',id:'p',href:'/crm/propostas/p',stage:'sent'});
 task.linked_proposals=[{id:'p'}];assert.deepEqual(taskProcessLinks(task),[{href:'/crm/propostas/p',title:'Proposta'}]);
 task.processes.push({kind:'order',id:'1:15683',href:'/programacao?OS=15683'});
 assert.equal(taskProcessLinks(task)[0].href,'/programacao?OS=15683');
 assert.deepEqual(taskProcessLinks({...task,redacted:true}),[]);
 assert.equal(taskProcessLinks({order_id:'10'})[0].href,'/programacao?OS=10');
 assert.deepEqual(taskProcessLinks({}),[]);
});

 test('report follow-up opens new commercial process instead of original OS',()=>{assert.equal(taskProcessLinks({order_id:'10',source_key:'manual:order-report-task:1',processes:[{kind:'opportunity',id:'new',href:'/crm?opportunity=new'}]})[0].href,'/crm?opportunity=new');});
