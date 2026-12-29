import 'server-only';
import {randomUUID} from 'node:crypto';
import {database} from '../db';
import {CrmError,uuid,text} from './model';
import {internalOrderDraft,internalOrderItems,withInternalOrderAverageCosts,internalOrderPrices} from './internal-order-model';
import {productAverageCosts} from './product-costs';
import {OrderInputError} from '../service-orders/model';
import {prepareOrder,advanceOrder} from '../service-orders/store';

async function transaction<T>(work:(c:any)=>Promise<T>){const c=await database().connect();try{await c.query('BEGIN READ WRITE');const r=await work(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
export async function internalOrderContext(id:string){
 uuid(id);const db=database();
 const proposal=(await db.query('SELECT status FROM crm_proposals WHERE id=$1',[id])).rows[0];
 const links=(await db.query("SELECT * FROM crm_order_links WHERE proposal_id=$1 AND state='complete' AND order_id IS NOT NULL ORDER BY created_at",[id])).rows;
 const existing=(await db.query(`SELECT b.id,b.company_id,b.order_id,b.state,b.message,b.document,b.created_at,b.actor,coalesce(nullif(trim(u.display_name),''),b.actor) actor_name FROM crm_proposal_internal_orders b LEFT JOIN web_user_access u ON lower(trim(u.email))=lower(trim(b.actor)) WHERE b.proposal_id=$1`,[id])).rows[0]||null;
 if(proposal?.status!=='won'||links.length!==1)return {eligible:false,existing,items:[]};
 let items=internalOrderItems(links[0].document);
 if(existing){items=existing.document.items;}
 {
  const costs:Awaited<ReturnType<typeof productAverageCosts>>=[];
  const codes=[...new Set(items.filter(item=>item.kind==='material').map(item=>item.code))];
  for(let offset=0;offset<codes.length;offset+=200)costs.push(...await productAverageCosts(String(links[0].document.company),codes.slice(offset,offset+200),db));
  items=items.map(item=>{if(item.kind==='service')return item;const cost=costs.find(c=>c.code===item.code);return {...item,price:existing?item.price:cost?.unitCost!==undefined&&cost.unitCost!==''?Number(cost.unitCost).toFixed(2):'',unitCost:cost?.unitCost||'',averageUnitCost:cost?.unitCost||'',manufacturerReference:cost?.manufacturerReference||'',lastPurchaseCost:cost?.lastPurchaseCost||'',lastPurchaseAt:cost?.lastPurchaseAt,supplierCost:cost?.supplierCost||'',supplierCostAt:cost?.supplierCostAt};});
 }
 return {eligible:items.length>0,items,existing,company:String(links[0].company_id),notes:(existing?.document||links[0].document).notes||'',internalNotes:(existing?.document||links[0].document).internalNotes||'',mainOrder:String(links[0].order_id)};
}
export async function generateInternalOrder(input:any,actor:string,deps={prepare:prepareOrder,advance:advanceOrder,costs:productAverageCosts}){
 const proposalId=uuid(input.id);
 const link=await transaction(async c=>{
  const proposal=(await c.query('SELECT * FROM crm_proposals WHERE id=$1 FOR UPDATE',[proposalId])).rows[0];
  if(!proposal||proposal.status!=='won')throw new CrmError('Gere primeiro o pedido de venda e a OS principal.');
  const existing=(await c.query('SELECT * FROM crm_proposal_internal_orders WHERE proposal_id=$1',[proposalId])).rows[0];
  if(existing)return existing;
  const mains=(await c.query("SELECT * FROM crm_order_links WHERE proposal_id=$1 AND state='complete' AND order_id IS NOT NULL ORDER BY created_at FOR SHARE",[proposalId])).rows;
  if(mains.length!==1)throw new CrmError('É necessário identificar uma única OS principal concluída.');
  const draft=internalOrderDraft(mains[0].document,String(input.company||''),text(input.notes??'',8000),text(input.internalNotes??'',8000));
  const codes=[...new Set(draft.items.filter(item=>item.kind==='material').map(item=>item.code))];
  const costs:Awaited<ReturnType<typeof productAverageCosts>>=[];
  for(let offset=0;offset<codes.length;offset+=200)costs.push(...await deps.costs(String(mains[0].document.company),codes.slice(offset,offset+200),c));
  const document=input.prices===undefined?withInternalOrderAverageCosts(draft,costs):internalOrderPrices({...draft,items:draft.items.map(item=>item.kind==='service'?item:{...item,unitCost:costs.find(c=>c.code===item.code)?.unitCost||'',unitCostSource:'average',unitCostAt:costs.find(c=>c.code===item.code)?.costAt||undefined})},input.prices);
  const id=randomUUID();
  return (await c.query('INSERT INTO crm_proposal_internal_orders(id,proposal_id,main_link_id,company_id,document,actor) VALUES($1,$2,$3,$4,$5::jsonb,$6) RETURNING *',[id,proposalId,mains[0].id,document.company,JSON.stringify(document),actor])).rows[0];
 });
 // Reuse the original owner and submission key, even after a timeout or page reload.
 let result:Awaited<ReturnType<typeof prepareOrder>>;
 try{result=await deps.prepare(link.actor,link.id,link.document,undefined,{proposalEquipmentOptional:!link.document.equipment});}
 catch(e){
  if(e instanceof OrderInputError)await transaction(c=>c.query('DELETE FROM crm_proposal_internal_orders WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM service_order_submissions WHERE id=$1)',[link.id]));
  throw e;
 }
 if(['ready','partial'].includes(result.state))result=await deps.advance(link.actor,link.id);
 return transaction(async c=>{
  await c.query('SELECT id FROM crm_proposal_internal_orders WHERE id=$1 FOR UPDATE',[link.id]);
  const persisted=(await c.query('SELECT state,m8_id,message,next_item FROM service_order_submissions WHERE id=$1 FOR SHARE',[link.id])).rows[0];
  if(persisted)result={...result,state:persisted.state,m8Id:persisted.m8_id,message:persisted.message,nextItem:persisted.next_item};
  await c.query('UPDATE crm_proposal_internal_orders SET state=$2,order_id=$3,message=$4,updated_at=now() WHERE id=$1',[link.id,result.state,result.m8Id||null,result.message||null]);
  if(result.state==='complete'&&result.m8Id){
   const main=(await c.query('SELECT company_id,order_id FROM crm_order_links WHERE id=$1',[link.main_link_id])).rows[0];
   const added=await c.query('INSERT INTO web_order_links(company_id,order_id,linked_company_id,linked_order_id,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(company_id,order_id,linked_company_id,linked_order_id) DO NOTHING RETURNING order_id',[main.company_id,main.order_id,link.company_id,result.m8Id,actor]);
   if(added.rows.length)await c.query("INSERT INTO crm_events(proposal_id,opportunity_id,actor,action,details) SELECT id,opportunity_id,$2,'internal_order_created',$3::jsonb FROM crm_proposals WHERE id=$1",[proposalId,actor,JSON.stringify({company:link.company_id,order:result.m8Id,mainCompany:main.company_id,mainOrder:main.order_id})]);
  }
  return {...result,linkId:link.id};
 });
}
