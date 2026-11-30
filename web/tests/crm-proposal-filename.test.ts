import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposalPdfFilename,proposalPdfDisposition} from '../lib/crm/proposal-filename';
test('CRM PDF name uses the proposal code, attendance, customer and equipment',()=>{
 const name=proposalPdfFilename({proposal_code:'MAN0001',names:{customer:'BRF (Faxinal dos Guedes)',equipment:'COMPRESSOR PARAFUSO - MODELO CPVS60 - SÉRIE BQD0110388'}},'LUBRIFICADO PREVENTIVA C UNIDADE E MOTOR 24000 HORAS');
 assert.equal(name,'MAN0001_LUBRIFICADO PREVENTIVA C UNIDADE E MOTOR 24000 HORAS_BRF (Faxinal dos Guedes)_COMPRESSOR PARAFUSO - MODELO CPVS60 - SÉRIE BQD0110388.pdf');
 assert.match(proposalPdfDisposition(name),/filename\*=UTF-8''MAN0001/);
 assert.equal(proposalPdfFilename({proposal_code:'LOC0001',names:{customer:'A/B\nCliente'}},'Teste: Serviço'),'LOC0001_Teste Serviço_A B Cliente_Sem equipamento.pdf');
});
