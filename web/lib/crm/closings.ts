import 'server-only';
import {randomUUID} from 'node:crypto';
import {database} from '../db';
import {CrmError,uuid,positive,text,version,proposalDraft,totalCents} from './model';
import {loadEdit} from '../service-orders/edit';
import {M8RequestError,m8Session} from '../service-orders/m8';
import {orderConfirmation} from './order-confirmation';
import {activeCompanyIds} from '../company-names';

/** Cancels only the local commercial closing; the linked OS and ERP remain untouched. */
export async function cancelClosing(input:any,actor:string){
 const id=uuid(input?.id),expected=version(input?.version),reason=text(input?.reason,4000,true,'Justificativa do cancelamento');
 const c=await database().connect();
 try{
  await c.query('BEGIN READ WRITE');
  const row=(await c.query('SELECT p.version,p.status,p.opportunity_id,cl.state,cl.company_id,cl.order_id,cl.task_id FROM crm_proposals p JOIN crm_closings cl ON cl.proposal_id=p.id WHERE p.id=$1 FOR UPDATE OF p,cl',[id])).rows[0];
  if(!row||row.version!==expected)throw new CrmError('O fechamento foi alterado. Atualize antes de cancelar.');
  if(row.status==='cancelled')throw new CrmError('Este fechamento já foi cancelado.');
  if(['sending','uncertain'].includes(row.state))throw new CrmError('Aguarde a confirmação da liberação antes de cancelar o fechamento.');
  if((await c.query("SELECT 1 FROM crm_proposal_email_attempts WHERE proposal_id=$1 AND state IN ('sending','uncertain')",[id])).rows.length)throw new CrmError('Há um envio de e-mail em andamento ou aguardando conferência.');
  const updated=(await c.query("UPDATE crm_proposals SET status='cancelled',version=version+1,updated_by=$2,updated_at=now() WHERE id=$1 RETURNING version",[id,actor])).rows[0];
  await c.query('UPDATE crm_closings SET removed_at=now() WHERE proposal_id=$1',[id]);
  await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,'closing_cancelled',$4::jsonb)",[row.opportunity_id,id,actor,JSON.stringify({reason,companyId:row.company_id,orderId:String(row.order_id),taskId:String(row.task_id||'')})]);
  if(row.task_id)await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Fechamento cancelado',$2,true,$3,$3)",[row.task_id,reason,actor]);
  await c.query('COMMIT');return updated;
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}

export {customerProcessSeller as closingSeller} from './customer-process-seller';
import {customerProcessSeller as closingSeller} from './customer-process-seller';
export async function closingForOrder(companyValue:unknown,orderValue:unknown){
 const company=positive(companyValue),order=positive(orderValue);
 const row=(await database().query("SELECT cl.proposal_id id,p.version,p.status FROM crm_closings cl JOIN crm_proposals p ON p.id=cl.proposal_id WHERE cl.company_id=$1 AND cl.order_id=$2 AND cl.removed_at IS NULL AND p.status<>'cancelled'",[company,order])).rows[0];
 return row||null;
}
export async function closingOrderChoices(q:string,company:string,page=1){
 if(!Number.isSafeInteger(page)||page<1||page>100000)throw new CrmError('Página inválida.');
 if(!activeCompanyIds.includes(company))throw new CrmError('Selecione um estabelecimento ativo para criar o fechamento. Use 29164 para Criciúma.');
 const rows=(await database().query(`SELECT id_m8::text id,numero_sequencia::text "displayId",cliente_nome name,equipamento detail FROM m8_ordens_servico WHERE company_id=$1 AND status NOT IN('Processado','Processada','Cancelado','Cancelada','Excluído','Excluída') AND (coalesce(numero_sequencia,id_m8)::text ILIKE $2 OR cliente_nome ILIKE $2) ORDER BY id_m8 DESC LIMIT 31 OFFSET $3`,[positive(company),'%'+text(q||'',150)+'%',(page-1)*30])).rows;
 return {rows:rows.slice(0,30),more:rows.length>30};
}
export async function closingOrderContext(companyValue:unknown,orderValue:unknown){
 const company=positive(companyValue),order=positive(orderValue);
 if(!activeCompanyIds.includes(String(company)))throw new CrmError('Selecione um estabelecimento ativo para criar o fechamento. Use 29164 para Criciúma.');
 const db=database();
 const os=(await db.query('SELECT * FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2',[company,order])).rows[0];
 if(!os)throw new CrmError('OS não encontrada nessa empresa.');
 const seller=await closingSeller(db,company,String(os.cliente_id));
 return {company,orderId:String(order),number:String(os.numero_sequencia||order),customer:String(os.cliente_id),customerName:os.cliente_nome,equipment:String(os.produto_equipamento_id||''),equipmentName:os.equipamento,seller,title:`Fechamento · OS ${os.numero_sequencia||order} · ${os.cliente_nome}`.slice(0,200)};
}
/** All local objects, including the original review task, commit together. */
export async function insertClosing(c:any,raw:any,actor:string,source:any,taskId?:string,sellerScope=''){
 const id=uuid(raw.id),company=positive(raw.company),order=positive(raw.orderId);
 await c.query('SELECT pg_advisory_xact_lock($1,$2)',[company,order]);
 const previous=(await c.query('SELECT cl.proposal_id,cl.task_id,p.created_by FROM crm_closings cl JOIN crm_proposals p ON p.id=cl.proposal_id WHERE cl.company_id=$1 AND cl.order_id=$2 AND cl.removed_at IS NULL',[company,order])).rows[0];
 if(previous?.proposal_id===id&&previous.created_by===actor)return {id,taskId:previous.task_id};
 if(previous)throw new CrmError('Esta OS já possui um fechamento. Abra o fechamento existente.');
 const os=(await c.query('SELECT * FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2',[company,order])).rows[0];
 if(!os||['Processado','Processada','Cancelado','Cancelada','Excluído','Excluída'].includes(os.status))throw new CrmError('Selecione uma OS aberta.');
 if(String(source.draft.customer)!==String(os.cliente_id))throw new CrmError('O cliente da OS mudou no M8. Atualize a sincronização antes de criar o fechamento.');
 const seller=await closingSeller(c,company,String(os.cliente_id));
 if(sellerScope&&seller.email.toLowerCase()!==sellerScope.toLowerCase())throw new CrmError('O cliente pertence a outro vendedor responsável.');
 const type=(await c.query("SELECT p.* FROM crm_proposal_types p WHERE p.code='MCA' AND p.active")).rows[0];
 if(!type)throw new CrmError('Ative o tipo MCA - Manutenção Corretiva Avulsa.');
 const orderTypes=(await c.query("SELECT m.m8_order_type_id::text id FROM crm_proposal_order_types m JOIN m8_order_type_catalog t ON t.id=m.m8_order_type_id WHERE m.proposal_type_id=$1 AND t.active AND upper(t.name) LIKE 'MCA%'",[type.id])).rows;
 const orderType=orderTypes.length===1?orderTypes[0]:null;
 if(!orderType)throw new CrmError('Vincule um único tipo de OS MCA ativo ao cadastro de fechamento MCA.');
 const title=text(raw.title||`Fechamento · OS ${os.numero_sequencia||order}`,200,true,'Título'),notes=text(raw.notes??'',20000),oid=randomUUID();
 const draft=proposalDraft({...source.draft,type:orderType.id,company:String(company),customer:String(os.cliente_id),notes:notes||source.draft.notes});
 if(seller.m8_employee_id)draft.seller=String(seller.m8_employee_id);
 draft.commercial={...draft.commercial,sellerEmail:seller.email,sellerName:seller.display_name||'',sellerPhone:seller.phone||'',validity:''};
 const commercial={documentKind:'closing',stage:'proposal',origin:'report_review',sellerEmail:seller.email};
 await c.query(`INSERT INTO crm_opportunities(id,type_id,title,customer_id,customer_name,company_id,notes,created_by,updated_by,commercial) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8,$9)`,[oid,type.opportunity_type_id,title,os.cliente_id,os.cliente_nome,company,notes,actor,JSON.stringify(commercial)]);
 await c.query(`INSERT INTO crm_proposals(id,opportunity_id,type_id,title,document,names,total_cents,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)`,[id,oid,type.id,title,JSON.stringify(draft),JSON.stringify(source.names),totalCents(draft),actor]);
 if(!taskId)taskId=(await c.query(`INSERT INTO web_tasks(source_key,cycle,origin,title,customer,equipment_name,source_status,priority,assigned_to,created_by,updated_by) VALUES($1,'manual','Fechamento',$2,$3,$4,'Em fechamento','normal',$5,$6,$6) RETURNING id::text`,['manual:crm-opportunity:'+oid,title,os.cliente_nome,source.names.equipment||'',seller.email,actor])).rows[0].id;
 await c.query('INSERT INTO crm_closings(proposal_id,company_id,order_id,task_id,origin) VALUES($1,$2,$3,$4,$5)',[id,company,order,taskId,['Revisão de Relatório','OS Existente'].includes(raw.origin)?raw.origin:'Atendimento Emergencial']);
 await c.query('INSERT INTO crm_task_opportunities(task_id,opportunity_id,created_by) VALUES($1,$2,$3) ON CONFLICT(task_id) DO NOTHING',[taskId,oid,actor]);
 await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Fechamento vinculado',$2,true,$3,'Sistema')",[taskId,`Continue o fechamento da OS ${os.numero_sequencia||order} em /crm/fechamentos/${id}`,actor]);
 await c.query("INSERT INTO crm_proposal_workflows(proposal_id) VALUES($1) ON CONFLICT DO NOTHING",[id]);
 await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,'closing_created',$4)",[oid,id,actor,JSON.stringify({company,order,taskId})]);
 await c.query('SELECT refresh_commercial_task($1)',[oid]);
 return {id,taskId};
}
export async function createClosing(raw:any,actor:string,sellerScope=''){
 const company=positive(raw.company),order=positive(raw.orderId);
 if(!activeCompanyIds.includes(String(company)))throw new CrmError('Selecione um estabelecimento ativo para criar o fechamento. Use 29164 para Criciúma.');
 const source=await loadEdit(String(company),String(order));
 const c=await database().connect();try{await c.query('BEGIN READ WRITE');const result=await insertClosing(c,raw,actor,source,undefined,sellerScope);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

/** Durable reservation precedes the single ERP PATCH. Ambiguous writes are read back, never blindly repeated. */
export async function finalizeClosing(raw:any,actor:string,session=m8Session){
 const id=uuid(raw.id),expected=version(raw.version),db=database(),c=await db.connect();let closing:any;
 try{
  await c.query('BEGIN READ WRITE');
  const p=(await c.query('SELECT * FROM crm_proposals WHERE id=$1 FOR UPDATE',[id])).rows[0];
  closing=(await c.query('SELECT * FROM crm_closings WHERE proposal_id=$1 FOR UPDATE',[id])).rows[0];
  if(!closing||!p)throw new CrmError('Fechamento não encontrado.');
  if(closing.state==='complete'){await c.query('COMMIT');return {complete:true};}
  if(closing.state==='sending'){if(Date.now()-new Date(closing.send_started_at).getTime()<120000)throw new CrmError('Liberação em andamento. Aguarde a confirmação.');closing.state='uncertain';}
  if(closing.state==='uncertain'&&raw.retryConfirmed===true)await c.query("UPDATE crm_closings SET state='sending',send_started_at=now(),error=NULL WHERE proposal_id=$1",[id]);
  if(closing.state==='draft'){
   if(p.version!==expected||p.status!=='pending')throw new CrmError('Atualize o fechamento antes de confirmar.');
   const wf=(await c.query('SELECT state FROM crm_proposal_workflows WHERE proposal_id=$1',[id])).rows[0];
   if(wf?.state!=='sent')throw new CrmError('Envie o fechamento ao cliente antes de confirmar o faturamento.');
   if((await c.query("SELECT 1 FROM crm_proposal_email_attempts WHERE proposal_id=$1 AND state IN('sending','uncertain')",[id])).rows.length)throw new CrmError('Confirme o envio pendente antes de faturar.');
   const confirmation=orderConfirmation(raw.confirmation,String(raw.confirmation?.payment||''));
   if(!(await c.query("SELECT 1 FROM service_order_registries WHERE kind='payment-terms' AND id::text=$1 AND active",[confirmation.payment])).rows.length)throw new CrmError('Condição de pagamento inválida.');
   if(confirmation.purchaseAttachmentId&&!(await c.query('SELECT 1 FROM crm_proposal_attachments WHERE id=$1 AND proposal_id=$2',[confirmation.purchaseAttachmentId,id])).rows.length)throw new CrmError('Anexo não pertence ao fechamento.');
   const flows=(await c.query("SELECT id,name FROM service_order_registries WHERE kind='flow-statuses' AND active AND upper(trim(name))='LIBERADO PARA FATURAMENTO'")).rows;
   if(flows.length!==1)throw new CrmError('Cadastre um único status fluxo ativo Liberado para Faturamento.');
   closing.target_flow_id=flows[0].id;
   closing.confirmation={...confirmation,actor};
   await c.query("UPDATE crm_closings SET state='sending',send_started_at=now(),confirmation=$2,target_flow_id=$3,error=NULL WHERE proposal_id=$1",[id,JSON.stringify({...confirmation,actor}),closing.target_flow_id]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 let writeAttempted=false,writeConfirmed=false;
 const path=`/v1/assistenciatecnica/ordemservico/${closing.order_id}`;
 try{
  const send=await session(Number(closing.company_id));
  const rows=await send(`/v1/assistenciatecnica/ordemservicocompleta?Id=${closing.order_id}&Page=1&PageSize=1`);
  if(!Array.isArray(rows)||rows.length!==1||String(rows[0]?.id)!==String(closing.order_id))throw new CrmError('Não foi possível confirmar a OS vinculada no M8.');
  const current=rows[0];
  if(String(current?.clienteId)!==String((await db.query('SELECT document->>\'customer\' customer FROM crm_proposals WHERE id=$1',[id])).rows[0]?.customer))throw new CrmError('O cliente da OS mudou. Confira o fechamento.');
  if(!['Pendente','Aprovado','Processado','Processada'].includes(String(current?.status)))throw new CrmError('A OS não está mais aberta para liberação.');
  if(String(current?.statusLancamentoId??current?.statusFluxoId)!==String(closing.target_flow_id)){
   if(['Processado','Processada'].includes(current.status))throw new CrmError('A OS já foi processada. Confira o fechamento antes de qualquer alteração.');
   if(closing.state==='uncertain'&&raw.retryConfirmed!==true)throw new CrmError('A liberação anterior ainda não foi confirmada no M8. Confira a OS antes de reenviar.');
   writeAttempted=true;
   await send(path+'/statusfluxo',{statusFluxoId:Number(closing.target_flow_id)},'PATCH');
  }
  writeConfirmed=true;
  const finish=await db.connect();try{
   await finish.query('BEGIN READ WRITE');
   await finish.query('SELECT id FROM crm_proposals WHERE id=$1 FOR UPDATE',[id]);
   const currentClosing=(await finish.query('SELECT state,confirmation FROM crm_closings WHERE proposal_id=$1 FOR UPDATE',[id])).rows[0];
   if(currentClosing.state==='complete'){await finish.query('COMMIT');return {complete:true};}
   await finish.query("UPDATE m8_ordens_servico SET status_lancamento_id=$3,status_lancamento_nome='Liberado para Faturamento',status=CASE WHEN $4::text IN('Processado','Processada') THEN $4 ELSE status END WHERE company_id=$1 AND id_m8=$2",[closing.company_id,closing.order_id,closing.target_flow_id,current.status]);
   await finish.query("UPDATE crm_closings SET state='complete',finalized_at=now(),error=NULL WHERE proposal_id=$1",[id]);
   await finish.query("UPDATE crm_proposals SET document=jsonb_set(document,'{payment}',to_jsonb($3::text)),status='won',version=version+1,updated_by=$2,updated_at=now() WHERE id=$1 AND status<>'won'",[id,actor,currentClosing.confirmation.payment]);
   await finish.query("SELECT refresh_commercial_task(opportunity_id) FROM crm_proposals WHERE id=$1",[id]);
   await finish.query("INSERT INTO crm_events(proposal_id,actor,action,details) VALUES($1,$2,'closing_released',$3)",[id,actor,JSON.stringify({company:closing.company_id,order:closing.order_id,flow:closing.target_flow_id})]);
   await finish.query('COMMIT');
  }catch(e){await finish.query('ROLLBACK');throw e;}finally{finish.release();}
  return {complete:true};
 }catch(e){const fail=await db.connect();try{await fail.query('BEGIN READ WRITE');const state=closing.state==='draft'&&!writeConfirmed&&(!writeAttempted||(e instanceof M8RequestError&&!e.uncertain))?'draft':'uncertain';await fail.query("UPDATE crm_closings SET state=$3,error=$2 WHERE proposal_id=$1 AND state<>'complete'",[id,(e as Error).message,state]);await fail.query('COMMIT');}finally{fail.release();}throw new CrmError((e as Error).message);}
}

export async function createReportClosing(c:any,taskId:string,company:number,orderId:string,notes:string,actor:string){
 const source=await loadEdit(String(company),orderId);
 return insertClosing(c,{id:randomUUID(),company,orderId,notes,origin:'Revisão de Relatório'},actor,source,taskId);
}
