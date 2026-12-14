import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposalDeliveryBlocker} from '../lib/crm/proposal-delivery-blocker';
import {renderProposalDelivery} from '../lib/crm/proposal-email';

test('PLN0014 cannot start rendering or sending while OP-137 is cancelled', async()=>{
  const proposal={status:'pending',opportunity_status:'cancelled',opportunity_number:137,version:5,workflow:{state:'reviewed'}};
  let rendered=false;
  await assert.rejects(renderProposalDelivery({id:'dc6df6ac-5fda-4563-a847-e64d36a92efb',version:5},{get:async()=>proposal,render:async()=>{rendered=true;},taxes:async()=>{throw Error('Unexpected tax lookup');}} as any),/OP-137 está cancelada/);
  assert.equal(rendered,false);
});
test('open processes remain available and terminal proposals are blocked',()=>{
  assert.equal(proposalDeliveryBlocker({status:'pending',opportunity_status:'open'}),'');
  assert.equal(proposalDeliveryBlocker({status:'won',opportunity_status:'won'}),'');
  assert.match(proposalDeliveryBlocker({status:'cancelled',opportunity_status:'open'}),/não pode ser enviada/);
  assert.match(proposalDeliveryBlocker({status:'pending',opportunity_status:'lost'}),/perdida/);
});
