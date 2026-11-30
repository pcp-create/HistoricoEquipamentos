import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyAverageCosts,effectiveProductCost,type AverageCost} from '../lib/crm/product-cost-model';
import {hydrateMissingProductCosts} from '../lib/crm/product-costs';
import {itemFinancials} from '../lib/crm/financials';
const base:AverageCost={code:'18981',unit:'UN',unitCost:'0',costAt:null,lastPurchaseCost:'236.24',lastPurchaseAt:'2026-01-26',supplierCost:'360',supplierCostAt:'2025-11-13'};
test('positive average wins; missing/zero average uses most recent positive cost',()=>{
 assert.equal(effectiveProductCost({...base,unitCost:'15'}).unitCost,'15');
 for(const unitCost of ['', '0'])assert.deepEqual(effectiveProductCost({...base,unitCost}),{unitCost:'236.24',unitCostSource:'last_purchase',unitCostAt:'2026-01-26'});
 assert.equal(effectiveProductCost({...base,supplierCostAt:'2026-02-01'}).unitCost,'360');
 assert.equal(effectiveProductCost({...base,supplierCost:'0',supplierCostAt:'2026-02-01'}).unitCost,'236.24');
 assert.equal(effectiveProductCost({...base,lastPurchaseAt:undefined}).unitCost,'360');
 assert.equal(effectiveProductCost({...base,lastPurchaseCost:'',supplierCost:'0'}).unitCost,'');
});
test('fallback respects units and computes total and margin',()=>{
 const item:any={kind:'material',code:'18981',quantity:'2',price:'900',quote:{unit:'UN'}};
 const corrected=applyAverageCosts([item],[base])[0];
 assert.equal(corrected.averageUnitCost,'0');
 assert.equal(corrected.unitCost,'236.24');
 assert.equal(itemFinancials(corrected).cost,47248);
 assert.equal(itemFinancials(corrected).profit,132752);
 assert.equal(applyAverageCosts([{...item,quote:{unit:'L'}}],[base])[0].unitCostReason,'unit_mismatch');
});
test('repair preserves recorded costs, services and commercial fields and is idempotent',async()=>{
 const rows=[{code:'18981',unit:'UN',average_cost:0,last_purchase_cost:236.24,last_purchase_at:'2026-01-26',supplier_cost:360,supplier_cost_at:'2025-11-13'}];
 const db={query:async()=>({rows})};
 const item:any={kind:'material',code:'18981',quantity:'2',price:'900',unitCost:'0',quote:{unit:'UN'}};
 const draft:any={company:'1',items:[item,{...item,unitCost:'12'},{...item,kind:'service'}]};
 const repaired=await hydrateMissingProductCosts(draft,db);
 assert.equal(repaired.items[0].unitCost,'236.24');
 assert.equal(repaired.items[0].price,'900');
 assert.equal(repaired.items[1],draft.items[1]);assert.equal(repaired.items[2],draft.items[2]);
 assert.equal(await hydrateMissingProductCosts(repaired,db),repaired);
 assert.equal(draft.items[0].unitCost,'0');
});
