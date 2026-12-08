import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposalDraft,emptyDraft,totalCents} from '../lib/crm/model';
import {hydrateProductCosts} from '../lib/crm/product-costs';
import {itemFinancials,proposalOrderDraft} from '../lib/crm/financials';
import {withCompositionCost,compositionSale} from '../lib/crm/product-cost-model';
import {proposalPdf} from '../lib/crm/pdf';
import {PDFDocument,PDFRawStream,decodePDFRawStream} from 'pdf-lib';
const quote=(code:string)=>({key:'catalog:'+code,kind:'material',code,name:'MATERIAL INTERNO '+code,unit:'UN',source:'Catalogo',referencePrice:'',minimumPrice:'',lastPrice:'',referenceAt:'',quantity:'1',price:'0',selected:true});
const sub=(code:string,quantity='1'):any=>({kind:'material',code,name:'MATERIAL INTERNO '+code,quantity,price:'0',unitCost:'9999',quote:quote(code)});
const kit:any={kind:'material',code:'16359',name:'KIT ROLAMENTOS',quantity:'3',price:'100',subproducts:[sub('10','2'),sub('11','0.5')]};
const draft=()=>({...emptyDraft(),company:'1',items:[kit]});
test('composition validates single-level materials and persists without trusting client costs',()=>{
 const parsed=proposalDraft(draft());
 assert.equal(parsed.items[0].subproducts?.length,2);
 assert.equal(parsed.items[0].subproducts?.[0].unitCost,undefined);
 for(const children of [[sub('16359')],[sub('10'),sub('10')],[{...sub('10'),kind:'service'}],[{...sub('10'),subproducts:[]}],[sub('10','0')],[sub('10','-1')]])assert.throws(()=>proposalDraft({...draft(),items:[{...kit,subproducts:children}]}));
 assert.throws(()=>proposalDraft({...draft(),items:[{...kit,kind:'service'}]}));
});
test('server costs use composition times kit quantity; missing costs do not imply zero and ERP receives main item only',async()=>{
 const db={query:async()=>({rows:[{code:'16359',unit:'UN',average_cost:5000},{code:'10',unit:'UN',average_cost:5},{code:'11',unit:'UN',average_cost:0,last_purchase_cost:20,last_purchase_at:'2026-11-30'}]})};
 const hydrated=await hydrateProductCosts(proposalDraft(draft()),db);
 assert.equal(hydrated.items[0].unitCost,'20');
 assert.equal(hydrated.items[0].unitCostSource,'composition');
 assert.equal(totalCents(hydrated),30000);
 assert.equal(itemFinancials(hydrated.items[0]).cost,6000);
 assert.equal(withCompositionCost({...hydrated.items[0],subproducts:[{...hydrated.items[0].subproducts![0],quantity:'4'}]}).unitCost,'20');
 const missing=await hydrateProductCosts(proposalDraft(draft()),{query:async()=>({rows:[{code:'10',unit:'UN',average_cost:5}]})});
 assert.equal(itemFinancials(missing.items[0]).cost,null);
 const os=proposalOrderDraft(hydrated);
 assert.equal(os.items.length,1);assert.equal(os.items[0].subproducts,undefined);assert.equal(os.items[0].code,'16359');
 assert.equal(hydrated.items[0].subproducts?.length,2);
});
test('customer PDF contains only main kit and no internal component names',async()=>{
 const bytes=await proposalPdf({number:1,customer_name:'CLIENTE',names:{},document:draft()});
 const pdf=await PDFDocument.load(bytes);
 const text=pdf.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream).map(([,o])=>Buffer.from(decodePDFRawStream(o as PDFRawStream).decode()).toString('latin1')).join('');
 const encoded=(value:string)=>Buffer.from(value,'latin1').toString('hex').toUpperCase();
 assert.ok(text.includes(encoded('KIT ROLAMENTOS')));
 assert.ok(!text.includes(encoded('MATERIAL INTERNO')));
});

test('subproduct sale references persist and sum quantities per kit without changing the commercial price',()=>{
 const parsed=proposalDraft({...draft(),items:[{...kit,subproducts:[{...sub('10','2'),kitSalePrice:'12.50'},{...sub('11','0.5'),kitSalePrice:'20'}]}]});
 const item=parsed.items[0];
 assert.equal(item.subproducts![0].kitSalePrice,'12.50');
 assert.deepEqual(compositionSale(item),{value:35,complete:true});
 assert.equal(totalCents(parsed),30000);
 assert.equal(proposalOrderDraft(parsed).items.length,1);
 assert.equal(proposalOrderDraft(parsed).items[0].price,'100');
 assert.deepEqual(compositionSale({...item,subproducts:[item.subproducts![0],sub('11')]}),{value:25,complete:false});
 assert.equal(compositionSale(kit),null);
 for(const value of ['-1','NaN','1.234'])assert.throws(()=>proposalDraft({...draft(),items:[{...kit,subproducts:[{...sub('10'),kitSalePrice:value}]}]}));
});
