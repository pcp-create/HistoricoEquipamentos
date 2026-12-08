import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flowStatusLabel} from '../lib/service-scheduling/flow-status-label';
test('flow codes appear once even when duplicated in ERP label',()=>{
 assert.equal(flowStatusLabel('7 - 7 - CONFERIDO',7),'7 - CONFERIDO');
 assert.equal(flowStatusLabel('22 – 22 – 22 – FALTANDO PEÇAS',22),'22 - FALTANDO PEÇAS');
 assert.equal(flowStatusLabel('8 - SERVIÇO AGENDADO',8),'8 - SERVIÇO AGENDADO');
 assert.equal(flowStatusLabel('SERVIÇO AGENDADO',8),'8 - SERVIÇO AGENDADO');
 assert.equal(flowStatusLabel(null),'Não informado');
});
