import 'server-only';
import {randomUUID} from 'node:crypto';
import {CrmError} from './model';
import {customerProcessSeller} from './customer-process-seller';
import {linkTaskOpportunity} from './task-opportunity';

/** Same transaction as the report task and attachment: all succeed or none do. */
export async function createReportOpportunity(c:any,taskId:string,company:number,orderId:string,notes:string,actor:string){
 const existing=(await c.query('SELECT opportunity_id FROM crm_task_opportunities WHERE task_id=$1',[taskId])).rows[0];
 if(existing)return existing.opportunity_id;
 const os=(await c.query('SELECT cliente_id,cliente_nome,produto_equipamento_id,equipamento,numero_sequencia FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2',[company,orderId])).rows[0];
 if(!os?.cliente_id)throw new CrmError('A OS precisa de um cliente identificado para gerar a oportunidade.');
 const type=(await c.query("SELECT id FROM crm_opportunity_types WHERE code='MAN' AND active")).rows[0];
 if(!type)throw new CrmError('Ative o tipo MAN - MANUTENÇÃO no CRM.');
 const seller=await customerProcessSeller(c,company,String(os.cliente_id));
 const id=randomUUID();
 const commercial={origin:'report_review',stage:'proposal',sellerEmail:seller.email,equipmentId:os.produto_equipamento_id?String(os.produto_equipamento_id):'',equipmentName:os.equipamento||'',originOrder:{company,orderId:String(orderId),number:String(os.numero_sequencia||orderId)},sourceTaskId:taskId};
 const opportunity=(await c.query(`INSERT INTO crm_opportunities(id,type_id,title,customer_id,customer_name,company_id,status,notes,created_by,updated_by,commercial)
 VALUES($1,$2,$3,$4,$5,$6,'open',$7,$8,$8,$9::jsonb) RETURNING id,number`,[id,type.id,`Revisão de relatório · OS ${os.numero_sequencia||orderId} · ${os.cliente_nome}`.slice(0,200),os.cliente_id,os.cliente_nome,company,notes,actor,JSON.stringify(commercial)])).rows[0];
 await c.query("INSERT INTO crm_events(opportunity_id,action,actor,details) VALUES($1,'opportunity_created',$2,$3::jsonb)",[id,actor,JSON.stringify({source:'report_review',taskId,company,orderId})]);
 await linkTaskOpportunity(c,taskId,id,actor);
 await c.query('SELECT refresh_commercial_task($1::uuid)',[id]);
 return opportunity.id;
}
