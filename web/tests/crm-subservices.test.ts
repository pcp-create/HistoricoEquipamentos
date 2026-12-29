import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyDraft,proposalDraft,totalCents} from '../lib/crm/model';
import {proposalOrderDraft,itemFinancials} from '../lib/crm/financials';
import {internalOrderDraft,withInternalOrderAverageCosts} from '../lib/crm/internal-order-model';
import {withCompositionCost} from '../lib/crm/product-cost-model';

const service=(code:string,quantity='1',unitCost='10'):any=>({kind:'service',code,name:`SERVIÇO INTERNO ${code}`,quantity,price:'0',unitCost,quote:{key:`service:${code}`,kind:'service',code,name:`SERVIÇO INTERNO ${code}`,unit:'UN',source:'Catálogo',referencePrice:'',minimumPrice:'',lastPrice:'',referenceAt:'',quantity,price:'0',selected:true}});
const parent:any={kind:'service',code:'100',name:'Manutenção principal',quantity:'3',price:'200',unitCost:'',subservices:[service('101','2','15.50')]};
test('subserviços ficam internos e compõem o custo do serviço principal',()=>{
 const draft=proposalDraft({...emptyDraft(),company:'1',items:[parent]});
 assert.equal(draft.items[0].subservices?.[0].unitCost,'15.50');
 assert.equal(withCompositionCost(draft.items[0]).unitCost,'31');
 assert.equal(itemFinancials(draft.items[0]).cost,9300);
 assert.equal(totalCents(draft),60000);
 assert.equal(proposalOrderDraft(draft).items[0].subservices,undefined);
 const internal=internalOrderDraft(draft,'1','','');
 assert.deepEqual(internal.items.map(item=>[item.kind,item.code,item.quantity,item.price]),[['service','101','6','15.50']]);
 assert.equal(withInternalOrderAverageCosts(internal,[]).items[0].price,'15.50');
});
test('subserviços inválidos não são aceitos',()=>{
 for(const children of [[service('100')],[service('101'),service('101')],[{...service('101'),kind:'material'}],[{...service('101'),subservices:[]}],[service('101','0')],[service('101','1','')]]){
  assert.throws(()=>proposalDraft({...emptyDraft(),items:[{...parent,subservices:children}]}));
 }
});
