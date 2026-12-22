import {crmListOrder} from './list-sort';
import {loseOpportunityProposals,cancelOpportunityProposals} from './opportunity-proposals';
import {canViewTask,taskAdministrator} from '../tasks/privacy';
import {taskOpportunityContext,linkTaskOpportunity} from './task-opportunity';
import {selectedOpportunityEquipment} from './opportunity-equipment';
import {scopedCrmDatabase} from './visibility';
import {crmListSearchSql} from './list-search';
import {personName} from '../person-name';
import {opportunitySellerNameSql,proposalSellerNameSql,proposalEstimatorNameSql,proposalCreatorNameSql} from './seller-sql';
import {representationDetails} from './representation';
import {visitOpportunityContext,transferVisitOpportunity} from "./visit-opportunity";
import {createOpportunityTask,syncOpportunityTask} from './opportunity-task';
import {opportunityStageSinceSql,proposalDisplayStatusSql,proposalStageSinceSql} from './stage-sql';
import {stageLimitSettings} from './stage-limit-store';
import {stageLimit} from './stage-limits';
import {lossDetails,createOpportunityLossTask} from './opportunity-loss';
import {currentProposalDocument} from './order-confirmation';
import {customerProfile} from './customer-profile';
import {itemApprovals} from './item-price-approval';
import {applyProposalTaxType} from './proposal-tax-type';
import {taxBudgetTypes} from './product-taxes';
import {hydrateProductTaxes} from './product-taxes';
import {hydrateProductCosts,hydrateMissingProductCosts} from './product-costs';
import {proposalFlowStatus} from './proposal-flow-status';
import {canEditProposalReview} from './review-access';
import {isReviewManager} from './review-admin';
import 'server-only';
import {database} from '../db';
import {CrmError,uuid,text,positive,version,requireServiceCosts,proposalDraft,emptyDraft,totalCents,conversionRate} from './model';
async function write<T>(work:(c:any)=>Promise<T>):Promise<T>{const c=await database().connect();try{await c.query('BEGIN READ WRITE');const result=await work(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');if((e as any)?.code==='23505')throw new CrmError('Este código já está cadastrado. Atualize a lista antes de tentar novamente.');throw e;}finally{c.release();}}
async function event(c:any,actor:string,action:string,opportunity:string|null,proposal:string|null,details:any){await c.query('INSERT INTO crm_events(actor,action,opportunity_id,proposal_id,details) VALUES($1,$2,$3,$4,$5::jsonb)',[actor,action,opportunity,proposal,JSON.stringify(details)]);}
export async function catalogs(){
 const db=database();const [o,p,m]=await Promise.all([
 db.query('SELECT * FROM crm_opportunity_types ORDER BY id'),
 db.query(`SELECT p.*,COALESCE((SELECT jsonb_agg(m8_order_type_id::text ORDER BY m8_order_type_id) FROM crm_proposal_order_types m WHERE m.proposal_type_id=p.id),'[]') AS order_types FROM crm_proposal_types p ORDER BY id`),
 db.query('SELECT id::text,name,active FROM m8_order_type_catalog ORDER BY id')]);
 return {opportunityTypes:o.rows,proposalTypes:p.rows,orderTypes:m.rows,commissionRules:(await db.query('SELECT id::text,supplier_id::text,name,active FROM crm_representation_commission_rules ORDER BY supplier_id,id')).rows,users:(await db.query('SELECT email,display_name FROM web_user_access WHERE enabled ORDER BY display_name')).rows};
}
// Keep the value live as proposals are added or edited; retain the manual estimate only without proposals.
const opportunityValueSql=`COALESCE((SELECT round(avg(p.total_cents))/100.0 FROM crm_proposals p WHERE p.opportunity_id=o.id),nullif(o.commercial->>'amount','')::numeric)`;
// Use audit transitions, not updated_at: changing a title or value must not restart the clock.
export async function crmOverview(sellerScope=''){
 const db=scopedCrmDatabase(sellerScope,'both',true);
 const r=(await db.query(`SELECT (SELECT count(*)::int FROM web_sales_leads) leads,(SELECT count(DISTINCT person_id)::int FROM m8_customer_directory) customers,(SELECT count(*)::int FROM crm_opportunities) opportunities,(SELECT count(*)::int FROM crm_proposals WHERE status<>'cancelled') proposals,(SELECT count(*)::int FROM crm_proposals WHERE status='cancelled') cancelled_proposals,
 (SELECT count(*)::int FROM crm_order_links WHERE order_id IS NOT NULL) orders,
 (SELECT count(DISTINCT p.opportunity_id)::int FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE l.order_id IS NOT NULL) converted,
 (SELECT coalesce(sum(${opportunityValueSql}),0) FROM crm_opportunities o) opportunity_value,
 (SELECT count(*)::int FROM crm_opportunities o WHERE ${opportunityValueSql} IS NULL) opportunities_without_value,
 (SELECT coalesce(sum(p.total_cents),0)/100.0 FROM crm_proposals p WHERE EXISTS(SELECT 1 FROM crm_order_links l WHERE l.proposal_id=p.id AND l.order_id IS NOT NULL)) sales_value`)).rows[0];
 const [visits,funnel]=await Promise.all([
 db.query("SELECT count(*) FILTER (WHERE status='scheduled')::int scheduled,count(*) FILTER (WHERE status='completed')::int completed FROM web_sales_visits"),
 db.query(`SELECT stage,count(*)::int count FROM (
 SELECT CASE WHEN EXISTS(SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=o.id AND l.order_id IS NOT NULL) THEN 'won'
 WHEN o.status<>'open' THEN o.status ELSE COALESCE(NULLIF(o.commercial->>'stage',''),'prospecting') END stage FROM crm_opportunities o
 ) stages GROUP BY stage`)
 ]);
 return {...r,visits:visits.rows[0],funnel:funnel.rows,conversion:conversionRate(r.opportunities,r.converted)};
}
// Workflow timestamps only change with the stage, unlike proposal.updated_at on every save.
// Audit events preserve the completion date even if account metadata is updated later.
// A non-selected alternative is not a lost sale. Keep persisted workflow states intact.
export async function listCrm(kind:string,q='',page=1,status='',mineActor='',sellerScope='',sort='',direction='asc'){
 if(!['opportunities','proposals','closings','orders'].includes(kind)||!Number.isSafeInteger(page)||page<1||page>100000)throw new CrmError('Consulta inválida.');
 const search='%'+text(q,150,false,'Pesquisa').replace(/[\\%_]/g,'\\$&')+'%';
 const closing=kind==='closings';if(closing)kind='proposals';
 const source=kind==='opportunities'?`SELECT o.*,(SELECT t.id::text FROM web_tasks t WHERE t.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) OR EXISTS(SELECT 1 FROM crm_task_opportunities x WHERE x.task_id=t.id AND x.opportunity_id=o.id) ORDER BY CASE WHEN t.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) THEN 0 ELSE 1 END,t.id LIMIT 1) task_id,${opportunitySellerNameSql} seller_name,${opportunityStageSinceSql} stage_since,${opportunityValueSql} effective_amount,customer.payload->>'municipioNome' customer_city,customer.payload->>'ufSigla' customer_state,COALESCE((SELECT u2.display_name FROM web_tasks t2 JOIN web_user_access u2 ON u2.email=t2.assigned_to WHERE t2.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) ORDER BY t2.id LIMIT 1),u.display_name,o.created_by) owner_name,t.name type_name,(SELECT count(*)::int FROM crm_proposals WHERE opportunity_id=o.id) proposal_count,(SELECT count(*)::int FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=o.id AND l.order_id IS NOT NULL) order_count FROM crm_opportunities o JOIN crm_opportunity_types t ON t.id=o.type_id LEFT JOIN web_user_access u ON u.email=o.created_by LEFT JOIN LATERAL (SELECT d.payload FROM m8_customer_directory d WHERE d.person_id=o.customer_id AND d.company_id=o.company_id LIMIT 1) customer ON true`
 :kind==='proposals'?`SELECT p.id,p.number,p.proposal_code,p.title,(SELECT cl.origin FROM crm_closings cl WHERE cl.proposal_id=p.id) closing_origin,COALESCE((SELECT cl.task_id::text FROM crm_closings cl WHERE cl.proposal_id=p.id),(SELECT t.id::text FROM web_tasks t WHERE t.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) OR EXISTS(SELECT 1 FROM crm_task_opportunities x WHERE x.task_id=t.id AND x.opportunity_id=o.id) ORDER BY CASE WHEN t.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) THEN 0 ELSE 1 END,t.id LIMIT 1),w.review_task_id::text) task_id,${proposalSellerNameSql} seller_name,${proposalEstimatorNameSql} estimator_name,${proposalCreatorNameSql} creator_name,${closing?`CASE WHEN p.status='won' THEN 'order' WHEN p.status<>'pending' THEN p.status ELSE coalesce(w.state,'creating') END`:proposalDisplayStatusSql} status,w.revision,p.opportunity_id,p.type_id,p.total_cents,p.version,p.created_at,p.updated_at,${proposalStageSinceSql} stage_since,p.names->>'equipment' equipment_name,o.number opportunity_number,o.status opportunity_status,o.customer_name,o.company_id,o.created_by owner_email,t.name type_name,t.creation_limit_minutes,coalesce(linked.order_id,(SELECT cl.order_id FROM crm_closings cl WHERE cl.proposal_id=p.id)) order_id,coalesce(linked.company_id,(SELECT cl.company_id FROM crm_closings cl WHERE cl.proposal_id=p.id)) order_company_id FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id JOIN crm_proposal_types t ON t.id=p.type_id LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id LEFT JOIN LATERAL (SELECT l.order_id,l.company_id FROM crm_order_links l WHERE l.proposal_id=p.id AND l.order_id IS NOT NULL ORDER BY l.created_at,l.id LIMIT 1) linked ON true`
 :`SELECT l.id,l.proposal_id,l.company_id,l.order_id,l.state,l.message,l.actor,l.created_at,l.updated_at,l.state status,p.number proposal_number,p.proposal_code,p.opportunity_id,o.number opportunity_number,COALESCE(NULLIF(d.name,''),o.customer_name) customer_name,COALESCE(NULLIF(trim(d.payload->>'nomeFantasia'),''),NULLIF(trim(d.payload->>'fantasia'),''),NULLIF(trim(d.payload->>'apelido'),''),'') customer_trade_name,d.document customer_document,p.title FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id JOIN crm_opportunities o ON o.id=p.opportunity_id LEFT JOIN LATERAL (SELECT name,document,payload FROM m8_customer_directory WHERE person_id=o.customer_id AND company_id=l.company_id ORDER BY collected_at DESC LIMIT 1) d ON true WHERE l.order_id IS NOT NULL`;
 const assignedProposal=`(lower(mp.created_by)=lower($3) OR lower(mo.created_by)=lower($3)
 OR EXISTS(SELECT 1 FROM crm_proposal_workflows mw WHERE mw.proposal_id=mp.id AND lower(mw.reviewer)=lower($3))
 OR lower(mp.document->'commercial'->>'sellerEmail')=lower($3)
 OR EXISTS(SELECT 1 FROM web_user_access mu WHERE lower(mu.email)=lower($3) AND mu.m8_employee_id IS NOT NULL AND mu.m8_employee_id::text=mp.document->>'seller'))`;
 const mineFilter=kind==='opportunities'?`(lower(records.created_by)=lower($3) OR EXISTS(SELECT 1 FROM web_tasks ot WHERE ot.source_key IN ('manual:crm-opportunity:'||records.id,'manual:crm-visit:'||records.id) AND lower(ot.assigned_to)=lower($3)) OR EXISTS(SELECT 1 FROM crm_proposals mp JOIN crm_opportunities mo ON mo.id=mp.opportunity_id WHERE mp.opportunity_id=records.id AND ${assignedProposal}))`
 :closing?`(EXISTS(SELECT 1 FROM crm_closings mc JOIN web_tasks mt ON mt.id=mc.task_id WHERE mc.proposal_id=records.id AND lower(mt.assigned_to)=lower($3)) OR EXISTS(SELECT 1 FROM crm_proposals mp JOIN crm_opportunities mo ON mo.id=mp.opportunity_id WHERE mp.id=records.id AND ${assignedProposal}))`
 :kind==='proposals'?`EXISTS(SELECT 1 FROM crm_proposals mp JOIN crm_opportunities mo ON mo.id=mp.opportunity_id WHERE mp.id=records.id AND ${assignedProposal})`:'true';
 const separation=kind==='proposals'?`${closing?"records.status<>'cancelled' AND ":''}${closing?'':'NOT '}EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.proposal_id=records.id)`:kind==='opportunities'?`coalesce(commercial->>'documentKind','')<>'closing'`:'true';
 const from=`WITH records AS (${source}) SELECT * FROM records WHERE ${separation} AND ${crmListSearchSql(kind)} AND ($2='' OR status=$2 OR ($2='order' AND status='won')) AND ($3='' OR ${mineFilter})`;
 const args=[search,status,mineActor];
 const db=scopedCrmDatabase(kind==='orders'?'':sellerScope,kind==='proposals'?'proposals':'both');const [rows,count]=await Promise.all([db.query(from+' ORDER BY '+crmListOrder(closing?'closings':kind,sort,direction)+' LIMIT 30 OFFSET $4',[...args,(page-1)*30]),db.query(`SELECT count(*)::int total FROM (${from}) r`,args)]);
 const limits=kind==='orders'?{}:(await stageLimitSettings()).limits;
 return {sellerRestricted:!!sellerScope,rows:rows.rows.map(row=>({...row,...(kind!=='orders'?{seller_name:personName(row.seller_name),owner_name:personName(row.owner_name),creator_name:personName(row.creator_name)}:{}),stage_limit_minutes:kind==='orders'?null:stageLimit(kind==='proposals'?'proposal':'opportunity',row,limits)})),total:count.rows[0].total,page};
}
export async function getOpportunity(id:string,sellerScope='',actor=''){uuid(id);const db=scopedCrmDatabase(sellerScope);const row=(await db.query(`SELECT o.*,${opportunityStageSinceSql} stage_since,${opportunityValueSql} effective_amount,(SELECT count(*)::int FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=o.id AND l.order_id IS NOT NULL) order_count,EXISTS(SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=o.id AND (l.order_id IS NOT NULL OR l.state NOT IN ('complete','validation_failed'))) customer_locked FROM crm_opportunities o WHERE o.id=$1`,[id])).rows[0];if(!row)throw new CrmError('Oportunidade não encontrada.');const tasks=(await db.query("SELECT t.id::text,t.title,t.status,t.due_date,t.restricted,t.assigned_to,t.followers,COALESCE(u.display_name,t.assigned_to) assignee_name FROM web_tasks t LEFT JOIN web_user_access u ON u.email=t.assigned_to WHERE t.source_key=ANY($1::text[]) OR EXISTS(SELECT 1 FROM crm_task_opportunities link WHERE link.task_id=t.id AND link.opportunity_id=$2) ORDER BY t.id",[[`manual:crm-opportunity:${id}`,`manual:crm-visit:${id}`],id])).rows;const admin=await taskAdministrator(actor);const visibleTasks=tasks.filter(t=>canViewTask(t,actor,admin));return {...row,task_id:visibleTasks.find(t=>!t.restricted)?.id||visibleTasks[0]?.id||null,tasks:visibleTasks,stage_limit_minutes:stageLimit('opportunity',row,(await stageLimitSettings()).limits),proposals:(await db.query(`SELECT p.id,p.number,p.proposal_code,p.title,${proposalDisplayStatusSql} status,p.total_cents,p.version,w.revision FROM crm_proposals p LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id WHERE p.opportunity_id=$1 ORDER BY p.number`,[id])).rows,history:(await db.query('SELECT e.id,e.action,e.actor,e.created_at,COALESCE(u.display_name,e.actor) author FROM crm_events e LEFT JOIN web_user_access u ON u.email=e.actor WHERE opportunity_id=$1 ORDER BY e.id DESC LIMIT 100',[id])).rows};}
export async function getProposal(id:string){
 uuid(id);const db=database();
 const row=(await db.query(`SELECT p.*,(SELECT e.details->>'reason' FROM crm_events e WHERE e.proposal_id=p.id AND e.action IN ('cancel_proposal','closing_cancelled') ORDER BY e.id DESC LIMIT 1) cancellation_reason,(SELECT pt.creation_limit_minutes FROM crm_proposal_types pt WHERE pt.id=p.type_id) creation_limit_minutes,${proposalStageSinceSql} stage_since,o.status opportunity_status,o.number opportunity_number,o.type_id opportunity_type_id,o.customer_name,o.company_id,o.lead_id,o.origin_lead_id,(SELECT t.id::text FROM web_tasks t WHERE t.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) ORDER BY t.id LIMIT 1) opportunity_task_id FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id WHERE p.id=$1`,[id])).rows[0];
 if(!row)throw new CrmError('Proposta não encontrada.');
 const customerDetails=/^\d+$/.test(String(row.document.customer||''))?(await db.query(`SELECT coalesce(nullif(trim(payload->>'nomeFantasia'),''),nullif(trim(payload->>'fantasia'),''),nullif(trim(payload->>'apelido'),'')) trade_name,payload->>'municipioNome' city,payload->>'ufSigla' state FROM m8_customer_directory WHERE person_id=$1 AND company_id=$2 ORDER BY collected_at DESC LIMIT 1`,[row.document.customer,row.company_id])).rows[0]||null:null;
 const [wf,revisions,attempt,links]=await Promise.all([
  db.query("SELECT w.*, COALESCE(NULLIF(TRIM(u.display_name), ''), w.reviewed_by) reviewed_name FROM crm_proposal_workflows w LEFT JOIN web_user_access u ON u.email=w.reviewed_by WHERE w.proposal_id=$1",[id]),
  db.query("SELECT r.revision,r.sent_at,r.sent_by,r.recipients,(SELECT jsonb_agg(jsonb_build_object('id',e.id,'sent_at',e.created_at,'actor_name',COALESCE(NULLIF(TRIM(eu.display_name),''),e.actor),'channel',e.details->>'channel','recipients',e.details->>'recipients') ORDER BY e.created_at) FROM crm_events e LEFT JOIN web_user_access eu ON lower(trim(eu.email))=lower(trim(e.actor)) WHERE e.proposal_id=r.proposal_id AND e.details->>'revision'=r.revision::text AND (e.action='proposal_sent' OR (e.action='proposal_email_reconciled' AND e.details->>'resolution'='sent'))) deliveries,COALESCE(NULLIF(TRIM(u.display_name),''),r.sent_by) sent_by_name FROM crm_proposal_sent_revisions r LEFT JOIN web_user_access u ON lower(trim(u.email))=lower(trim(r.sent_by)) WHERE r.proposal_id=$1 ORDER BY r.revision DESC",[id]),
  db.query("SELECT id,actor,state,created_at,(state='uncertain' OR created_at<now()-interval '2 minutes') can_resolve FROM crm_proposal_email_attempts WHERE proposal_id=$1 AND state IN ('sending','uncertain')",[id]),
  db.query("SELECT l.id,l.company_id,l.order_id,l.state,(SELECT e.details->'confirmation' FROM crm_events e WHERE e.proposal_id=l.proposal_id AND e.action='conversion_requested' AND e.details->>'link'=l.id::text ORDER BY e.id DESC LIMIT 1) confirmation,l.document->'commercial'->>'paymentName' payment_name,l.document->>'type' order_type,COALESCE(NULLIF(l.message,''),NULLIF(s.message,'')) message,COALESCE((to_jsonb(l)->>'attachments_pending')::boolean,false) attachments_pending,l.actor,COALESCE(NULLIF(TRIM(u.display_name),''),l.actor) actor_name,l.created_at,s.updated_at submission_updated_at FROM crm_order_links l LEFT JOIN service_order_submissions s ON s.id=l.submission_id LEFT JOIN web_user_access u ON lower(trim(u.email))=lower(trim(l.actor)) WHERE l.proposal_id=$1 ORDER BY l.created_at DESC",[id]),
 ]);
 const workflow=wf.rows[0]||{state:'creating',revision:0};
 const snapshot=workflow.state==='sent'?(await db.query('SELECT document,names,title FROM crm_proposal_sent_revisions WHERE proposal_id=$1 AND revision=$2',[id,workflow.revision])).rows[0]:null;
 if(workflow.state==='sent'&&!snapshot)throw new CrmError('A versão enviada não está disponível.');
 const priceRestorations=(await db.query("SELECT r.id::text,r.product_id::text,r.original_price,r.temporary_price,r.error FROM crm_price_restorations r JOIN crm_order_links l ON l.submission_id=r.submission_id WHERE l.proposal_id=$1 AND r.state<>'restored'",[id])).rows;
 const priceApprovals=(await db.query("SELECT a.task_id::text,t.approval_state,t.approval_reason,t.approval_decided_at,u.display_name approver_name FROM crm_price_approvals a JOIN web_tasks t ON t.id=a.task_id LEFT JOIN web_user_access u ON u.email=t.approval_approver WHERE a.proposal_id=$1 ORDER BY a.id DESC LIMIT 10",[id])).rows;
 return {...row,customerDetails,closing:(await db.query('SELECT cl.*,coalesce(os.numero_sequencia,cl.order_id)::text order_number FROM crm_closings cl LEFT JOIN m8_ordens_servico os ON os.company_id=cl.company_id AND os.id_m8=cl.order_id WHERE cl.proposal_id=$1',[id])).rows[0]||null,stage_limit_minutes:stageLimit('proposal',{...row,workflow},(await stageLimitSettings()).limits),itemPriceApprovals:await itemApprovals(db,id,snapshot?.document||row.document,row.lead_id||''),priceApprovals,priceRestorations,...(snapshot?{title:snapshot.title,names:snapshot.names}:{}),workflow,sentRevisions:revisions.rows,emailAttempt:attempt.rows[0]||null,document:snapshot?await hydrateMissingProductCosts(currentProposalDocument(row.document,snapshot.document),db):await hydrateProductCosts(await applyProposalTaxType(row.document,row.type_id)),links:links.rows};
}
export async function saveOpportunity(raw:any,actor:string){
 const id=uuid(raw.id),title=text(raw.title,200,true,'Título'),type=positive(raw.typeId),lead=raw.leadId?uuid(raw.leadId):null,customer=lead?null:positive(raw.customerId),company=positive(raw.company);
 if(lead&&raw.customerId)throw new CrmError('Selecione um cliente ou um lead.');
 if(![1,2,27404,29164,29165].includes(company)||!['open','lost','cancelled','won'].includes(raw.status??'open'))throw new CrmError('Empresa ou situação inválida.');
 return write(async c=>{
 let sourceVisit:any=null;
 if(raw.sourceTaskId){
  await c.query("SELECT pg_advisory_xact_lock(81021,1)");
  if(raw.sourceVisitId)throw new CrmError('Informe apenas uma origem para a oportunidade.');
  if(typeof raw.sourceTaskId!=='string'||!/^\d{1,18}$/.test(raw.sourceTaskId))throw new CrmError('Tarefa inválida.');
  await c.query('SELECT id FROM web_tasks WHERE id=$1 FOR UPDATE',[raw.sourceTaskId]);
  const context=await taskOpportunityContext(raw.sourceTaskId,actor,c);
  if(context.opportunity_id)return (await c.query('SELECT * FROM crm_opportunities WHERE id=$1',[context.opportunity_id])).rows[0];
  if(context.initial&&'sourceVisitId' in context.initial)throw new CrmError('Abra a oportunidade pela visita vinculada.');
  if((await c.query('SELECT 1 FROM crm_opportunities WHERE id=$1',[id])).rows.length)throw new CrmError('Abra a oportunidade existente pelo processo vinculado.');
 }

 if(raw.sourceVisitId){
  uuid(raw.sourceVisitId);
  await c.query('SELECT id FROM web_sales_visits WHERE id=$1 FOR UPDATE',[raw.sourceVisitId]);
  sourceVisit=await visitOpportunityContext(raw.sourceVisitId,actor,c);
  if(sourceVisit.opportunity_id)return (await c.query('SELECT * FROM crm_opportunities WHERE id=$1',[sourceVisit.opportunity_id])).rows[0];
  if(String(customer||'')!==String(sourceVisit.initial.customer_id)||String(lead||'')!==String(sourceVisit.initial.lead_id))throw new CrmError('Mantenha o cliente da visita para gerar esta oportunidade.');
  raw.commercial={...raw.commercial,origin:'visit',stage:'proposal'};
 }

 const t=(await c.query('SELECT id,code FROM crm_opportunity_types WHERE id=$1 AND active',[type])).rows[0];
 const user=lead?(await c.query('SELECT enabled,role FROM web_user_access WHERE email=$1',[actor])).rows[0]:null;
 const client=lead?(await c.query('SELECT name FROM web_sales_leads WHERE id=$1',[lead])).rows[0]:(await c.query('SELECT name FROM m8_customer_directory WHERE person_id=$1 ORDER BY company_id LIMIT 1',[customer])).rows[0];
 if(!t||!client||(lead&&!user?.enabled))throw new CrmError('Selecione um tipo ativo e um cliente ou lead disponível.');
 const old=(await c.query('SELECT * FROM crm_opportunities WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(company===27404 && (!old || Number(old.company_id)!==27404))throw new CrmError('O estabelecimento 27404 está disponível somente para consulta de histórico. Selecione 29164 para uma nova oportunidade de Criciúma.');
 if(old?.commercial?.documentKind==='closing')throw new CrmError('Edite este processo pela aba Fechamentos.');
 if(raw.status==='won'&&old?.status!=='won')throw new CrmError('A oportunidade será concretizada após a criação da OS.');
 if(old&&['lost','cancelled'].includes(raw.status)&&(await c.query("SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=$1 AND (l.order_id IS NOT NULL OR l.state NOT IN ('complete','validation_failed')) LIMIT 1",[id])).rows.length)throw new CrmError('A oportunidade possui pedido criado ou em andamento e não pode ser encerrada.');
 if(old&&['lost','cancelled'].includes(raw.status)&&(await c.query("SELECT 1 FROM crm_proposal_email_attempts a JOIN crm_proposals p ON p.id=a.proposal_id WHERE p.opportunity_id=$1 AND a.state IN ('sending','uncertain') LIMIT 1",[id])).rows.length)throw new CrmError('Há um envio de proposta em andamento ou aguardando conferência.');
 if(old?.status==='won'&&(raw.status??old.status)!=='won')throw new CrmError('Esta oportunidade já foi concretizada.');
 if(old&&!raw.version){if(old.created_by===actor)return old;throw new CrmError('Identificador já utilizado.');}
 if(old&&old.version!==version(raw.version))throw new CrmError('A oportunidade foi alterada. Reabra antes de salvar.');
 const accountChanged=!!old&&(String(old.customer_id??'')!==String(customer??'')||String(old.lead_id??'')!==String(lead??''));
 const proposals=old?(await c.query('SELECT id FROM crm_proposals WHERE opportunity_id=$1 FOR UPDATE',[id])).rows:[];
 const losing=!!old&&raw.status==='lost'&&old.status!=='lost';
 const cancelling=!!old&&raw.status==='cancelled';
 if(cancelling&&(await c.query("SELECT 1 FROM crm_proposals WHERE opportunity_id=$1 AND status IN ('won','converting') LIMIT 1",[id])).rows.length)throw new CrmError('Há uma proposta ganha ou em integração. Confira o pedido antes de cancelar a oportunidade.');
 if(cancelling&&raw.confirmCancelProposals!==true)throw new CrmError('Confirme o cancelamento das propostas em aberto e o encerramento automático das tarefas vinculadas.');
 if(losing&&(await c.query("SELECT 1 FROM crm_proposals WHERE opportunity_id=$1 AND status IN ('won','converting') LIMIT 1",[id])).rows.length)throw new CrmError('Há uma proposta ganha ou em integração. Confira o pedido antes de marcar a oportunidade como perdida.');
 if(losing&&proposals.length&&raw.confirmLoseProposals!==true)throw new CrmError('Confirme que as propostas em aberto desta oportunidade também serão marcadas como perdidas.');
 const companyChanged=!!old&&Number(old.company_id)!==company;
 if(old&&proposals.length&&Number(old.type_id)!==type)throw new CrmError('Tipo não pode ser trocado após incluir propostas.');
 if(companyChanged&&(await c.query("SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=$1 AND (l.order_id IS NOT NULL OR l.state NOT IN ('complete','validation_failed')) LIMIT 1",[id])).rows.length)throw new CrmError('A empresa não pode ser alterada após a geração ou durante o envio da OS.');
 if(companyChanged&&(await c.query("SELECT 1 FROM crm_proposal_email_attempts a JOIN crm_proposals p ON p.id=a.proposal_id WHERE p.opportunity_id=$1 AND a.state IN ('sending','uncertain') LIMIT 1",[id])).rows.length)throw new CrmError('Aguarde a conclusão ou conferência do envio de proposta antes de alterar a empresa.');
 if(accountChanged&&(await c.query("SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=$1 AND (l.order_id IS NOT NULL OR l.state NOT IN ('complete','validation_failed')) LIMIT 1",[id])).rows.length)throw new CrmError('O cliente não pode ser alterado após a geração ou durante o envio do pedido.');
 if(accountChanged&&(await c.query("SELECT 1 FROM crm_proposal_email_attempts a JOIN crm_proposals p ON p.id=a.proposal_id WHERE p.opportunity_id=$1 AND a.state IN ('sending','uncertain') LIMIT 1",[id])).rows.length)throw new CrmError('Aguarde a conclusão ou conferência do envio de proposta antes de alterar o cliente.');
 const details=raw.commercial??old?.commercial??{};
 const stages=['prospecting','qualification','proposal','negotiation','financial','closed'];
 if(!details||typeof details!=='object'||Array.isArray(details))throw new CrmError('Informações comerciais inválidas.');
 const stage=details.stage??'prospecting',probability=Number(details.probability??0),amount=String(details.amount??'');
 const closeDate=text(details.closeDate??'',10,false,'Data de fechamento'),contact=text(details.contact??'',160,false,'Contato');
 const contactId=details.contactId?uuid(details.contactId):'';
 if(contactId&&!(await c.query("SELECT 1 FROM web_customer_contacts WHERE id=$1 AND customer_key=$2 AND deleted_at IS NULL",[contactId,lead?'lead:'+lead:'m8:'+customer])).rows.length)throw new CrmError('Selecione um contato do cliente ou lead da oportunidade.');
 const origin=text(details.origin??old?.commercial?.origin??'',40,false,'Origem');
 if(!['','visit','preventive','customer_contact','report_review'].includes(origin))throw new CrmError('Selecione uma origem válida para a oportunidade.');
 if(!stages.includes(stage)||!Number.isFinite(probability)||probability<0||probability>100||(amount&&!/^\d{1,10}(\.\d{1,2})?$/.test(amount))||(closeDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(closeDate)||!Number.isFinite(Date.parse(closeDate))||new Date(closeDate).toISOString().slice(0,10)!==closeDate)))throw new CrmError('Confira fase, probabilidade, valor e data de fechamento.');
 const profile=customerProfile(details.customerProfile??(accountChanged?{}:old?.commercial?.customerProfile)??{});
 const cancellationReason=(raw.status??old?.status)==='cancelled'
  ?text(details.cancellationReason??old?.commercial?.cancellationReason??'',4000,true,'Motivo do cancelamento')
  :old?.commercial?.cancellationReason;
 const loss=(raw.status??old?.status)==='lost'?lossDetails(details.loss??old?.commercial?.loss):old?.commercial?.loss;
 if(old?.status==='lost'&&old.commercial?.loss?.taskId&&loss&&(loss.reason!==old.commercial.loss.reason||loss.actionPlan!==old.commercial.loss.actionPlan))throw new CrmError('Registre a correção do plano na tarefa de aprovação vinculada.');
 const sellerEmail=text(details.sellerEmail||old?.commercial?.sellerEmail||sourceVisit?.visit.seller||'',200,true,'Vendedor responsável').toLowerCase();
 const alertDays=details.alertDays==null||details.alertDays===''?null:Number(details.alertDays);
 if(alertDays!==null&&!closeDate)throw new CrmError('Informe a data prevista de fechamento para programar o alerta.');
 if(alertDays!==null&&(!Number.isInteger(alertDays)||alertDays<0||alertDays>365))throw new CrmError('Dias de alerta: informe um número inteiro entre 0 e 365.');
 if(!(await c.query('SELECT 1 FROM web_user_access WHERE email=$1 AND enabled',[sellerEmail])).rows.length)throw new CrmError('Selecione um vendedor ativo.');
 const representation=representationDetails(details.representation??old?.commercial?.representation,t.code);
 const equipment=await selectedOpportunityEquipment(c,details.equipmentId??(accountChanged?'':old?.commercial?.equipmentId),customer,lead);
 const commercial={...equipment,stage,probability,amount,closeDate,contact,contactId,origin,sellerEmail,alertDays,representation,customerProfile:profile,...(cancellationReason?{cancellationReason}:{}),...(loss?{loss:{...old?.commercial?.loss,...loss}}:{})};
 const originLead=lead || old?.lead_id || (accountChanged&&old?.customer_id?null:old?.origin_lead_id) || null;
 const args=[id,type,title,customer,client.name,company,raw.status??'open',text(raw.notes??'',10000,false,'Observações da oportunidade'),actor,JSON.stringify(commercial),lead,originLead];
 const row=(await c.query(old?`UPDATE crm_opportunities SET type_id=$2,title=$3,customer_id=$4,customer_name=$5,company_id=$6,status=$7,notes=$8,updated_by=$9,updated_at=now(),version=version+1,commercial=$10::jsonb,lead_id=$11,origin_lead_id=$12 WHERE id=$1 RETURNING *`:`INSERT INTO crm_opportunities(id,type_id,title,customer_id,customer_name,company_id,status,notes,created_by,updated_by,commercial,lead_id,origin_lead_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10::jsonb,$11,$12) RETURNING *`,args)).rows[0];
 if(cancelling)await cancelOpportunityProposals(c,id,actor,cancellationReason!);
 if(losing)await loseOpportunityProposals(c,id,actor,loss?.reason);
 if(raw.sourceTaskId)await linkTaskOpportunity(c,raw.sourceTaskId,row.id,actor);
 if(sourceVisit)await transferVisitOpportunity(c,sourceVisit.visit,row,actor,sourceVisit.customer);
 else if(!old&&!raw.sourceTaskId&&row.status==='open')await createOpportunityTask(c,row,actor);
 if(old||sourceVisit||raw.sourceTaskId)await syncOpportunityTask(c,row,actor);
 if(raw.sourceTaskId||cancelling)await c.query('SELECT refresh_commercial_task($1::uuid)',[row.id]);
 if(row.status==='lost'&&(old?.status!=='lost'||!old?.commercial?.loss?.taskId)){
  row.commercial.loss=await createOpportunityLossTask(c,row,actor,loss!);
  await c.query('UPDATE crm_opportunities SET commercial=$2::jsonb WHERE id=$1',[id,JSON.stringify(row.commercial)]);
 }
 if((accountChanged||companyChanged)&&proposals.length){
  await c.query(`UPDATE crm_proposals SET document=jsonb_set(jsonb_set(jsonb_set(document,'{company}',to_jsonb($5::text),true),'{customer}',to_jsonb($2::text),true),'{items}',COALESCE((SELECT jsonb_agg(item-'taxes' ORDER BY ord) FROM jsonb_array_elements(COALESCE(document->'items','[]'::jsonb)) WITH ORDINALITY AS entry(item,ord)),'[]'::jsonb),true),names=jsonb_set(names,'{customer}',to_jsonb($3::text),true),version=version+1,updated_at=now(),updated_by=$4 WHERE opportunity_id=$1`,[id,customer == null ? '' : String(customer),client.name,actor,String(company)]);
  await c.query("UPDATE crm_proposal_workflows w SET state='creating',revision=CASE WHEN w.state='sent' THEN w.revision+1 ELSE w.revision END,reviewed_by=NULL,reviewed_at=NULL,updated_at=now() FROM crm_proposals p WHERE p.opportunity_id=$1 AND p.id=w.proposal_id AND w.state IN ('sent','reviewed')",[id]);
  await c.query("UPDATE web_tasks t SET customer=$2,updated_at=now(),version=t.version+1 FROM crm_proposal_workflows w JOIN crm_proposals p ON p.id=w.proposal_id WHERE p.opportunity_id=$1 AND w.state='in_review' AND t.id=w.review_task_id",[id,client.name]);
 }
 await event(c,actor,old?'opportunity_updated':'opportunity_created',id,null,{before:old,after:row});return row;
 });
}
export async function createProposal(raw:any,actor:string){
 const id=uuid(raw.id),opportunity=uuid(raw.opportunityId),type=positive(raw.typeId),title=text(raw.title,200,true,'Título');
 return write(async c=>{
 const existing=(await c.query('SELECT * FROM crm_proposals WHERE id=$1',[id])).rows[0];if(existing){if(existing.created_by!==actor||existing.opportunity_id!==opportunity||Number(existing.type_id)!==type)throw new CrmError('Identificador já utilizado.');return existing;}
 const o=(await c.query('SELECT * FROM crm_opportunities WHERE id=$1 FOR UPDATE',[opportunity])).rows[0];
 const t=(await c.query('SELECT * FROM crm_proposal_types WHERE id=$1 AND active AND opportunity_type_id=$2',[type,o?.type_id])).rows[0];
 if(o?.commercial?.documentKind==='closing')throw new CrmError('Abra o documento existente pela aba Fechamentos.');
 if(!o||o.status!=='open'||!t)throw new CrmError('Selecione uma oportunidade aberta e um tipo de proposta compatível.');
 const draft={...emptyDraft(),company:String(o.company_id),customer:o.customer_id?String(o.customer_id):'',flowStatus:proposalFlowStatus};
 const row=(await c.query(`INSERT INTO crm_proposals(id,opportunity_id,type_id,title,document,names,created_by,updated_by) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$7) RETURNING *`,[id,opportunity,type,title,JSON.stringify(draft),JSON.stringify({customer:o.customer_name,equipment:''}),actor])).rows[0];
 await event(c,actor,'proposal_created',opportunity,id,{title,type});return row;
 });
}
export async function saveProposal(raw:any,actor:string){
 const id=uuid(raw.id),expected=version(raw.version);let draft={...proposalDraft(raw.draft),flowStatus:proposalFlowStatus};
 requireServiceCosts(draft);
 // Simulate before taking a row lock. Recheck the version inside the transaction.
 const source=(await database().query('SELECT p.version,p.type_id,o.company_id,o.customer_id FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id WHERE p.id=$1',[id])).rows[0];
 if(!source||source.version!==expected)throw new CrmError('A proposta foi alterada. Reabra antes de salvar.');
 draft.company=String(source.company_id);draft.customer=source.customer_id?String(source.customer_id):'';
 draft=await applyProposalTaxType(draft,raw.typeId??source.type_id);
 if(draft.commercial?.taxBudgetType&&draft.customer)draft=await hydrateProductTaxes(draft);
 return write(async c=>{
 const p=(await c.query('SELECT p.*,o.customer_id,o.customer_name,o.company_id FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id WHERE p.id=$1 FOR UPDATE OF p',[id])).rows[0];
 if(!p||p.version!==expected)throw new CrmError('A proposta foi alterada. Reabra antes de salvar.');
 if(['won','lost','cancelled'].includes(p.status))throw new CrmError('Esta proposta está concluída ou encerrada e não pode ser alterada.');
 if(draft.commercial?.estimatorEmail && draft.commercial.estimatorEmail!==p.document?.commercial?.estimatorEmail && !(await c.query('SELECT 1 FROM web_user_access WHERE lower(email)=lower($1) AND enabled',[draft.commercial.estimatorEmail])).rows.length)throw new CrmError('Selecione um orçamentista ativo.');
 if(raw.status!==undefined&&raw.status!==p.status)throw new CrmError('A situação da proposta é atualizada pelas ações do fluxo.');
 const workflow=(await c.query('SELECT state,reviewer,review_requested_by FROM crm_proposal_workflows WHERE proposal_id=$1 FOR UPDATE',[id])).rows[0];
 if((await c.query("SELECT 1 FROM crm_proposal_email_attempts WHERE proposal_id=$1 AND state IN ('sending','uncertain')",[id])).rows.length)throw new CrmError('Há um envio de e-mail em andamento ou aguardando conferência.');
 if(workflow?.state==='sent'||workflow?.state==='reviewed')throw new CrmError('Solicite uma nova revisão antes de alterar esta proposta.');
 if(workflow?.state==='in_review'&&!canEditProposalReview(workflow,actor)&&!await isReviewManager(c,actor))throw new CrmError('Somente o solicitante, o revisor designado ou um gestor/administrador pode editar a proposta durante a revisão.');
 if(p.status==='converting'||(await c.query("SELECT 1 FROM crm_order_links WHERE proposal_id=$1 AND state NOT IN('complete','validation_failed') LIMIT 1",[id])).rows.length)throw new CrmError('Existe um envio de OS pendente. Conclua a conferência antes de editar a proposta.');
 if(!(p.status==='won'?['won']:['pending','lost','cancelled']).includes(raw.status??p.status))throw new CrmError('Situação inválida.');
 const closing=(await c.query('SELECT * FROM crm_closings WHERE proposal_id=$1',[id])).rows[0];
 if(closing&&(closing.state!=='draft'||(raw.typeId!=null&&Number(raw.typeId)!==Number(p.type_id))||draft.type!==p.document.type||draft.equipment!==p.document.equipment))throw new CrmError('Mantenha o tipo de fechamento e o equipamento da OS vinculada. Fechamentos em liberação não podem ser editados.');
 const proposalTypeId=raw.typeId==null?Number(p.type_id):positive(raw.typeId);
 if(proposalTypeId!==Number(p.type_id)&&!(await c.query('SELECT 1 FROM crm_proposal_types t JOIN crm_opportunities o ON o.type_id=t.opportunity_type_id WHERE t.id=$1 AND o.id=$2 AND t.active',[proposalTypeId,p.opportunity_id])).rows.length)throw new CrmError('Selecione um tipo de proposta ativo e compatível com a oportunidade.');
 draft.company=String(p.company_id);draft.customer=p.customer_id?String(p.customer_id):'';
 draft=await hydrateProductCosts(draft,c);
 if(draft.type&&!(await c.query('SELECT 1 FROM crm_proposal_order_types WHERE proposal_type_id=$1 AND m8_order_type_id=$2',[proposalTypeId,positive(draft.type)])).rows.length)throw new CrmError('O tipo de OS não está vinculado a este tipo de proposta nos cadastros.');
 const names={customer:p.customer_name,equipment:text(raw.names?.equipment??'',500,false,'Descrição do equipamento')};
 const result=(await c.query('UPDATE crm_proposals SET title=$2,status=$3,document=$4::jsonb,names=$5::jsonb,total_cents=$6,updated_by=$7,type_id=$8,updated_at=now(),version=version+1 WHERE id=$1 RETURNING *',[id,text(raw.title??p.title,200,true,'Título da proposta'),raw.status??p.status,JSON.stringify(draft),JSON.stringify(names),totalCents(draft),actor,proposalTypeId])).rows[0];
 await event(c,actor,'proposal_updated',p.opportunity_id,id,{before:p.document,after:draft,status:result.status,beforeTypeId:p.type_id,afterTypeId:proposalTypeId});return result;
 });
}
export async function saveCatalog(raw:any,actor:string){
 const kind=raw.kind;if(!['opportunity','proposal'].includes(kind))throw new CrmError('Cadastro inválido.');
 const code=text(raw.code,20,true,'Prefixo').toUpperCase(),name=text(raw.name,200,true,'Nome do tipo'),notes=text(raw.notes??'',2000,false,'Observações do tipo'),active=raw.active;
 if(!/^[A-Z0-9_-]+$/.test(code)||typeof active!=='boolean')throw new CrmError('Código ou situação inválidos.');
 let fiscal:{id:string;name:string}|undefined;
 if(kind==='proposal'&&raw.taxBudgetType){
  const fiscalId=String(positive(raw.taxBudgetType));
  fiscal=(await taxBudgetTypes('1')).find(t=>t.id===fiscalId);
  if(!fiscal)throw new CrmError('Selecione um tipo de orçamento fiscal ativo do M8.');
 }
 const table=kind==='opportunity'?'crm_opportunity_types':'crm_proposal_types';
 return write(async c=>{
 const id=raw.id?positive(raw.id):null;
 const old=id?(await c.query(`SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`,[id])).rows[0]:null;
 if(id&&(!old||old.version!==version(raw.version)))throw new CrmError('Cadastro alterado. Reabra antes de salvar.');
 const parent=kind==='proposal'?positive(raw.opportunityTypeId):null;
 if(parent&&!(await c.query('SELECT id FROM crm_opportunity_types WHERE id=$1',[parent])).rows.length)throw new CrmError('Tipo de oportunidade inválido.');
 if(old&&kind==='proposal'&&Number(old.opportunity_type_id)!==parent&&(await c.query('SELECT id FROM crm_proposals WHERE type_id=$1 LIMIT 1',[id])).rows.length)throw new CrmError('Tipo de proposta já utilizado: mantenha o tipo de oportunidade.');
 const values=[code,name,notes,active,...(parent?[parent]:[])];
 const row=(await c.query(id?`UPDATE ${table} SET code=$1,name=$2,notes=$3,active=$4,version=version+1${parent?',opportunity_type_id=$5':''} WHERE id=$${values.length+1} RETURNING *`:`INSERT INTO ${table}(code,name,notes,active${parent?',opportunity_type_id':''}) VALUES(${values.map((_,i)=>'$'+(i+1))}) RETURNING *`,id?[...values,id]:values)).rows[0];
 if(kind==='proposal'){
 if(raw.creationLimitMinutes!==undefined){
  const limit=raw.creationLimitMinutes;
  if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>5256000))throw new CrmError('Informe um tempo de criação entre 1 minuto e 3650 dias.');
  const updated=(await c.query('UPDATE crm_proposal_types SET creation_limit_minutes=$2 WHERE id=$1 RETURNING *',[row.id,limit])).rows[0];Object.assign(row,updated);
 }
 if(raw.customerEquipmentOnly!==undefined){
  if(typeof raw.customerEquipmentOnly!=='boolean')throw new CrmError('Informe se a busca de equipamentos deve ser restrita ao cliente.');
  const updated=(await c.query('UPDATE crm_proposal_types SET customer_equipment_only=$2 WHERE id=$1 RETURNING *',[row.id,raw.customerEquipmentOnly])).rows[0];Object.assign(row,updated);
 }
 if(raw.equipmentRequired!==undefined){
  if(typeof raw.equipmentRequired!=='boolean')throw new CrmError('Informe se o tipo de proposta exige equipamento.');
  const updated=(await c.query('UPDATE crm_proposal_types SET equipment_required=$2 WHERE id=$1 RETURNING *',[row.id,raw.equipmentRequired])).rows[0];Object.assign(row,updated);
 }
 if(raw.taxBudgetType!==undefined){
  const updated=(await c.query('UPDATE crm_proposal_types SET tax_budget_type=$2,tax_budget_name=$3 WHERE id=$1 RETURNING *',[row.id,fiscal?.id||null,fiscal?.name||''])).rows[0];Object.assign(row,updated);
 }
 if(!Array.isArray(raw.orderTypes)||raw.orderTypes.length>30)throw new CrmError('Informe até 30 IDs de tipos de OS.');
 const ids=[...new Set(raw.orderTypes.map(positive))];
 await c.query('DELETE FROM crm_proposal_order_types WHERE proposal_type_id=$1',[row.id]);
 for(const mapped of ids)await c.query('INSERT INTO crm_proposal_order_types VALUES($1,$2)',[row.id,mapped]);
 }
 await event(c,actor,'catalog_updated',null,null,{kind,before:old,after:row,orderTypes:raw.orderTypes});return row;
 });
}
