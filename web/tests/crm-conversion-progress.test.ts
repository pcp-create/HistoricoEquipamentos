import {test} from 'node:test';
import assert from 'node:assert/strict';
import {finishConversion} from '../lib/crm/conversion-progress';
const wait=async()=>{};
test('resumes the same rejected step then completes remaining items',async()=>{
 const ids:string[]=[];
 const states=[{state:'partial',nextItem:0},{state:'ready',nextItem:1},{state:'complete',nextItem:2}];
 const result=await finishConversion({state:'ready',linkId:'same',nextItem:0},async id=>{ids.push(id);return {...states.shift()!,linkId:id};},wait);
 assert.equal(result.state,'complete');assert.deepEqual(ids,['same','same','same']);
});
test('stops persistent refusals after two automatic attempts',async()=>{
 let calls=0;const partial={state:'partial',nextItem:0,linkId:'same'};
 await finishConversion(partial,async()=>{calls++;return partial;},wait);assert.equal(calls,2);
});
for(const state of ['uncertain','sending','rejected','complete'])test(`never retries ${state}`,async()=>{
 await finishConversion({state,linkId:'same'},async()=>{throw Error('Unexpected write');},wait);
});
test('does not retry an invoiced OS',async()=>{
 await finishConversion({state:'partial',linkId:'same',message:'Ordem Serviço faturado não permite alteração!'},async()=>{throw Error('Unexpected write');},wait);
});
test('a lost response is surfaced without blind retries',async()=>{
 let calls=0;await assert.rejects(finishConversion({state:'ready',linkId:'same'},async()=>{calls++;throw Error('Network');},wait),/Network/);assert.equal(calls,1);
});
