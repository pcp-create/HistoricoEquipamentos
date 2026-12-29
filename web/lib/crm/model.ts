import {itemFinancials} from './financials';
import {parseQuote,blankQuote,QuoteValidation} from '../quotes/types';
import type {OrderDraft} from '../service-orders/model';
export class CrmError extends Error {}
function itemQuote(raw:any,label:string){
 try{return parseQuote({...blankQuote(),items:[raw]}).items[0];}
 catch(error){if(error instanceof QuoteValidation)throw new CrmError(`${label} — ${error.message.replace(/^Item 1 — /,'')}`);throw error;}
}
export const uuid=(v:unknown)=>{if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v))throw new CrmError('Identificador inválido.');return v;};
export function text(v:unknown,max=200,required=false,field='Texto'){
 if(typeof v!=='string')throw new CrmError(`${field}: formato inválido. Informe um texto.`);
 if(required&&!v.trim())throw new CrmError(`${field}: preenchimento obrigatório.`);
 if(v.length>max)throw new CrmError(`${field}: limite de ${max.toLocaleString('pt-BR')} caracteres; informado ${v.length.toLocaleString('pt-BR')}.`);
 return v.trim();
}
const fieldLabels:Record<string,string>={company:'Empresa',type:'Tipo de OS',customer:'Cliente',equipment:'Equipamento',serviceType:'Tipo Atendimento',origin:'Origem Atendimento',seller:'Vendedor',technician:'Técnico',payment:'Condição de Pagamento',expected:'Data Entrega Prevista',delivery:'Data Entrega',situation:'Situação Ordem Serviço',flowStatus:'Status Fluxo',freight:'Frete',notes:'Observações',internalNotes:'Observações internas',contact:'Contato',phone:'Telefone',validity:'Validade da proposta',sellerName:'Nome do vendedor',sellerEmail:'Vendedor responsável no portal',sellerPhone:'Telefone do vendedor',paymentName:'Condição de pagamento',freightName:'Descrição do frete',carrier:'Transportadora',deliveryDays:'Prazo de entrega em dias úteis',taxBudgetType:'Tipo de orçamento fiscal',backupEnabled:'Equipamento Backup',backupDays:'Prazo de utilização do backup',backupRentalIncluded:'Locação embutida',backupRentalValue:'Valor da locação embutida',backupTerms:'Condições de empréstimo na proposta'};
export function positive(v:unknown){if(!/^[1-9]\d{0,9}$/.test(String(v))||Number(v)>2147483647)throw new CrmError('Identificador numérico inválido.');return Number(v);}
export function version(v:unknown){if(!Number.isSafeInteger(v)||Number(v)<1)throw new CrmError('Versão inválida.');return Number(v);}
export const emptyDraft=():OrderDraft=>({company:'',type:'',customer:'',equipment:'',serviceType:'',origin:'',seller:'',technician:'',payment:'',expected:'',delivery:'',situation:'',flowStatus:'',freight:'',notes:'',internalNotes:'',items:[],extra:{}});
/** Drafts may be incomplete. Full ERP validation runs only before conversion. */
export function proposalDraft(raw:any):OrderDraft {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new CrmError('Dados da proposta inválidos.');
 const out=emptyDraft();
 for(const k of Object.keys(out).filter(k=>!['items','extra'].includes(k))) (out as any)[k]=text(raw[k]??'',k==='notes'||k==='internalNotes'?20000:150,false,fieldLabels[k]||k);
 if(!Array.isArray(raw.items)||raw.items.length>200)throw new CrmError('Use até 200 itens na proposta.');
 let componentCount=0;
 out.items=raw.items.map((r:any,index:number)=>{
  const itemLabel=`Item ${index+1}${typeof r?.code==='string' ? ` (código ${r.code})` : ''}`;
  if(!r||!['material','service'].includes(r.kind))throw new CrmError('Item inválido.');
  const quantity=text(r.quantity,20,true,`${itemLabel} — Quantidade`),price=text(r.price,20,true,`${itemLabel} — Valor unitário`);
  if(!/^\d{1,7}(\.\d{1,3})?$/.test(quantity)||Number(quantity)<=0||!/^\d{1,8}(\.\d{1,2})?$/.test(price)||Number(quantity)*Number(price)>100000000)throw new CrmError('Confira quantidades e valores dos itens.');
  const discountPercent=text(r.discountPercent??'',6,false,`${itemLabel} — Desconto`);
  if(discountPercent&&(!/^\d{1,3}(\.\d{1,2})?$/.test(discountPercent)||Number(discountPercent)>100))throw new CrmError('Informe um desconto de 0 a 100%, com até duas casas decimais.');
  const unitCost=text(r.unitCost??'',20,false,`${itemLabel} — Custo unitário`);
  if(unitCost&&(!/^\d{1,8}(\.\d{1,6})?$/.test(unitCost)||Number(quantity)*Number(unitCost)>100000000))throw new CrmError('Confira o custo unitário dos itens.');
  const quote=r.quote?itemQuote({...r.quote,kind:r.kind,code:r.code,name:r.name,quantity,price,selected:true},itemLabel):undefined;
  let subproducts:OrderDraft['items']|undefined;
  let subservices:OrderDraft['items']|undefined;
  if(r.subproducts!==undefined){
   if(r.kind!=='material'||!Array.isArray(r.subproducts)||r.subproducts.length>100)throw new CrmError('Use até 100 subprodutos por material.');
   componentCount+=r.subproducts.length;
   if(componentCount>1000)throw new CrmError('Use até 1000 subprodutos na proposta.');
   const seen=new Set<string>();
   subproducts=r.subproducts.map((sub:any,subIndex:number)=>{
    const subLabel=`${itemLabel} — Subproduto ${subIndex+1}`;
    if(!sub||sub.kind!=='material'||sub.subproducts!==undefined)throw new CrmError('Subprodutos devem ser materiais sem outra composição.');
    const code=String(positive(sub.code));
    if(code===String(r.code)||seen.has(code))throw new CrmError('Não repita o produto principal ou outro material na composição.');
    seen.add(code);
    const quantity=text(sub.quantity,20,true,`${subLabel} — Quantidade`);
    if(!/^\d{1,7}(\.\d{1,3})?$/.test(quantity)||Number(quantity)<=0)throw new CrmError('Informe uma quantidade positiva por unidade do kit.');
    const kitSalePrice=text(sub.kitSalePrice??'',20,false,`${subLabel} — Venda unitária`);
    if(kitSalePrice && (!/^\d{1,8}(\.\d{1,2})?$/.test(kitSalePrice)||Number(kitSalePrice)*Number(quantity)>100000000))throw new CrmError('Confira o valor de venda do subproduto.');
    const unit=text(sub.quote?.unit??'',50,false,`${subLabel} — Unidade`);
    const quote=itemQuote({...sub.quote,kind:'material',code,name:text(sub.name,500,true,`${subLabel} — Nome`),unit,quantity,price:'0',selected:true},subLabel);
    // Costs are hydrated from the catalogue on the server, never accepted from the browser.
    return {kind:'material',code,name:quote.name,quantity,price:'0',quote,...(kitSalePrice?{kitSalePrice}:{})};
   });
  }
  if(r.subservices!==undefined){
   if(r.kind!=='service'||!Array.isArray(r.subservices)||r.subservices.length>100)throw new CrmError('Use até 100 subserviços por serviço.');
   componentCount+=r.subservices.length;
   if(componentCount>1000)throw new CrmError('Use até 1000 subitens na proposta.');
   const seen=new Set<string>();
   subservices=r.subservices.map((sub:any,subIndex:number)=>{
    const subLabel=`${itemLabel} — Subserviço ${subIndex+1}`;
    if(!sub||sub.kind!=='service'||sub.subproducts!==undefined||sub.subservices!==undefined)throw new CrmError('Subserviços devem ser serviços sem outra composição.');
    const code=String(positive(sub.code));
    if(code===String(r.code)||seen.has(code))throw new CrmError('Não repita o serviço principal ou outro serviço na composição.');
    seen.add(code);
    const quantity=text(sub.quantity,20,true,`${subLabel} — Quantidade`);
    if(!/^\d{1,7}(\.\d{1,3})?$/.test(quantity)||Number(quantity)<=0)throw new CrmError('Informe uma quantidade positiva por unidade do serviço principal.');
    const unitCost=text(sub.unitCost??'',20,true,`${subLabel} — Custo unitário`);
    if(!/^\d{1,8}(\.\d{1,6})?$/.test(unitCost)||Number(quantity)*Number(unitCost)>100000000)throw new CrmError('Confira o custo unitário do subserviço.');
    const name=text(sub.name,500,true,`${subLabel} — Nome`);
    const quote=itemQuote({...sub.quote,kind:'service',code,name,unit:text(sub.quote?.unit??'',50,false,`${subLabel} — Unidade`),quantity,price:'0',selected:true},subLabel);
    return {kind:'service' as const,code,name:quote.name,quantity,price:'0',unitCost,quote};
   });
  }
  return {...(subproducts?{subproducts}:{}),...(subservices?{subservices}:{}),deliveryLeadTime:text(r.deliveryLeadTime??'',100,false,`${itemLabel} — Prazo de entrega`),discountPercent,unitCost,...(quote?{quote}:{}),kind:r.kind,code:String(positive(r.code)),name:text(r.name,500,true,`${itemLabel} — Nome`),quantity,price,notes:text(r.notes??'',20000,false,`${itemLabel} — Observações`),internalNotes:text(r.internalNotes??'',20000,false,`${itemLabel} — Observações internas`)};
 });
 if(raw.commercial!==undefined){
  if(!raw.commercial||typeof raw.commercial!=='object'||Array.isArray(raw.commercial))throw new CrmError('Condições comerciais inválidas.');
  out.commercial=Object.fromEntries(['contact','phone','validity','sellerName','sellerEmail','estimatorEmail','sellerPhone','paymentName','freightName','carrier','deliveryDays','taxBudgetType'].filter(k=>Object.hasOwn(raw.commercial,k)).map(k=>[k,text(raw.commercial[k],500,false,fieldLabels[k]||k)]));
  for(const k of ['backupEnabled','backupDays','backupRentalIncluded','backupRentalValue','backupTerms'])if(Object.hasOwn(raw.commercial,k))out.commercial[k]=text(raw.commercial[k],k==='backupTerms'?4000:30,false,fieldLabels[k]||k);
  for(const k of ['backupEnabled','backupRentalIncluded'])if(out.commercial[k]&&!['yes','no'].includes(out.commercial[k]))throw new CrmError('Confira as opções de equipamento backup.');
  if(out.commercial.backupDays&&!/^[1-9]\d{0,3}$/.test(out.commercial.backupDays))throw new CrmError('Informe o prazo de utilização entre 1 e 9999 dias.');
  if(out.commercial.backupRentalValue&&!/^\d{1,8}(\.\d{1,2})?$/.test(out.commercial.backupRentalValue))throw new CrmError('Confira o valor da locação embutida.');
 }
 if(out.commercial?.deliveryDays&&!/^\d{1,4}$/.test(out.commercial.deliveryDays))throw new CrmError('Informe o prazo de entrega em dias úteis (0 a 9999).');
 if(out.commercial?.taxBudgetType)positive(out.commercial.taxBudgetType);
 if(raw.extra){if(typeof raw.extra!=='object'||Array.isArray(raw.extra)||Object.keys(raw.extra).length>100)throw new CrmError('Campos adicionais inválidos.');out.extra=Object.fromEntries(Object.entries(raw.extra).map(([k,v])=>[text(k,100,true,'Nome do campo adicional'),text(v,10000,false,`Campo adicional: ${k}`)]));}
 return out;
}
export function totalCents(d:OrderDraft){return d.items.reduce((n,i)=>n+itemFinancials(i).sale,0);}
export const conversionRate=(opportunities:number,converted:number)=>opportunities?Math.round(converted/opportunities*1000)/10:0;

export function requireServiceCosts(draft: OrderDraft) {
 const missing = draft.items.find(item => item.kind === 'service' && !String(item.unitCost ?? '').trim());
 if (missing) throw new CrmError('Informe o custo unitário do serviço: ' + missing.name + '.');
}
