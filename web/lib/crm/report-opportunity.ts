import 'server-only';
import {randomUUID} from 'node:crypto';
import {CrmError} from './model';
import {linkTaskOpportunity} from './task-opportunity';

/** Same transaction as the report task and attachment: all succeed or none do. */
export async function createReportOpportunity(c:any,taskId:string,company:number,orderId:string,notes:string,actor:string){
 const existing=(await c.query('SELECT opportunity_id FROM crm_task_opportunities WHERE task_id=$1',[taskId])).rows[0];
 if(existing)return existing.opportunity_id;
 const os=(await c.query('SELECT cliente_id,cliente_nome,produto_equipamento_id,equipamento,numero_sequencia FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2',[company,orderId])).rows[0];
 if(!os?.cliente_id)throw new CrmError('A OS precisa de um cliente identificado para gerar a oportunidade.');
 const type=(await c.query("SELECT id FROM crm_opportunity_types WHERE code='MAN' AND active")).rows[0];
 if(!type)throw new CrmError('Ative o tipo MAN - MANUTENÇÃO no CRM.');
 const registry=(await c.query('SELECT seller_user,sellers FROM web_customer_registry WHERE person_id=$1 AND company_id IN ($2,1) ORDER BY (company_id=$2) DESC LIMIT 1',[os.cliente_id,company])).rows[0];
 let sellers:any[]=[];
 if(registry?.seller_user)sellers=(await c.query('SELECT email FROM web_user_access WHERE lower(email)=lower($1) AND enabled',[registry.seller_user])).rows;
 else {
  const configured=registry?.sellers||[];
  const seller=configured.find((s:any)=>s.padrao)||(configured.length===1?configured[0]:null);
  if(seller?.vendedorId)sellers=(await c.query('SELECT email FROM web_user_access WHERE m8_employee_id=$1 AND enabled',[seller.vendedorId])).rows;
 }
 if(sellers.length!==1)throw new CrmError('Configure um vendedor responsável ativo e único no cadastro do cliente antes de gerar a oportunidade.');
 const id=randomUUID();
 const commercial={origin:'report_review',stage:'proposal',sellerEmail:sellers[0].email,equipmentId:os.produto_equipamento_id?String(os.produto_equipamento_id):'',equipmentName:os.equipamento||'',originOrder:{company,orderId:String(orderId),number:String(os.numero_sequencia||orderId)},sourceTaskId:taskId};
 const opportunity=(await c.query(`INSERT INTO crm_opportunities(id,type_id,title,customer_id,customer_name,company_id,status,notes,created_by,updated_by,commercial)
 VALUES($1,$2,$3,$4,$5,$6,'open',$7,$8,$8,$9::jsonb) RETURNING id,number`,[id,type.id,`Revisão de relatório · OS ${os.numero_sequencia||orderId} · ${os.cliente_nome}`.slice(0,200),os.cliente_id,os.cliente_nome,company,notes,actor,JSON.stringify(commercial)])).rows[0];
 await c.query("INSERT INTO crm_events(opportunity_id,action,actor,details) VALUES($1,'opportunity_created',$2,$3::jsonb)",[id,actor,JSON.stringify({source:'report_review',taskId,company,orderId})]);
 await linkTaskOpportunity(c,taskId,id,actor);
 await c.query('SELECT refresh_commercial_task($1::uuid)',[id]);
 return opportunity.id;
}
