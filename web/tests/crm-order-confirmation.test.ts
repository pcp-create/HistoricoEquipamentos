import test from 'node:test';
import assert from 'node:assert/strict';
import {orderConfirmation,confirmationInternalNotes} from '../lib/crm/order-confirmation';
test('OS requires explicit payment confirmation and an approver',()=>{
 for(const input of [undefined,{}, {payment:'3',approver:'Ana'}, {payment:'3',paymentConfirmed:true,approver:'  '}])assert.throws(()=>orderConfirmation(input,'3'));
 assert.throws(()=>orderConfirmation({payment:'2',paymentConfirmed:true,approver:'Ana'},'3'));
 assert.throws(()=>orderConfirmation({payment:'',paymentConfirmed:true,approver:'Ana'},''));
});
test('confirmation preserves approved details and optional notes',()=>{
 assert.deepEqual(orderConfirmation({payment:'3',paymentConfirmed:true,approver:' Ana ',notes:' Entregar pela manhã '},'3'),{payment:'3',paymentConfirmed:true,approver:'Ana',notes:'Entregar pela manhã',purchaseOrder:'',purchaseAttachmentId:''});
 assert.equal(orderConfirmation({payment:'3',paymentConfirmed:true,approver:'Ana'},'3').notes,'');
 assert.throws(()=>orderConfirmation({payment:'3',paymentConfirmed:true,approver:'Ana',notes:'x'.repeat(2001)},'3'));
});

test('internal notes retain header and identify confirmer with Brasilia timestamp',()=>{
 const confirmation=orderConfirmation({payment:'3',paymentConfirmed:true,approver:'Ana',purchaseOrder:'PC-123',notes:'Entregar na portaria'},'3');
 const notes=confirmationInternalNotes('Observação do cabeçalho',confirmation,'João Silva',new Date('2026-12-03T15:30:00Z'),'Boleto');
 assert.ok(notes.startsWith('Observação do cabeçalho\n\nPedido confirmado por: João Silva'));
 assert.match(notes,/03\/12\/2026, 12:30:00/);assert.match(notes,/Pedido aprovado por: Ana/);assert.match(notes,/Pedido de Compras: PC-123/);assert.match(notes,/Entregar na portaria/);
});
