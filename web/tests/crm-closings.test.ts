import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {insertClosing,finalizeClosing,cancelClosing,closingOrderChoices,closingOrderContext,createClosing} from '../lib/crm/closings';
import {emptyDraft} from '../lib/crm/model';
import {M8RequestError} from '../lib/service-orders/m8';
import {proposalEmailSettings,saveProposalEmailSettings} from '../lib/crm/proposal-email';
import {scopedCrmDatabase} from '../lib/crm/visibility';
import {taskMacroStage} from '../lib/tasks/kanban';
import {taskProcessLinks} from '../lib/tasks/process-link';
import {fillCustomerEmail} from '../lib/service-scheduling/customer-email-template';

test('retired Criciúma establishment cannot start a new closing',async()=>{
 await assert.rejects(closingOrderChoices('15531','27404'),/29164/);
 await assert.rejects(closingOrderContext('27404','15531'),/29164/);
 await assert.rejects(createClosing({company:'27404',orderId:'15531'},'seller'),/29164/);
});

test('closing preserves review task, stages, isolated email, and releases only original OS with safe retries',async()=>{
 const db=new PGlite(),g=globalThis as any,old=g.historyPool;
 const query=(s:string,a?:any[])=>db.query(s.replace('BEGIN READ WRITE','BEGIN'),a);
 g.historyPool={query,connect:async()=>({query,release(){}})};
 try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;
 CREATE TABLE web_tasks(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,source_key text,cycle text,title text,origin text,customer text,equipment_name text,source_status text,status text DEFAULT 'not_started',priority text,order_company int,order_id bigint,order_number text,assigned_to text,source_resolved boolean DEFAULT false,completed_at timestamptz,created_by text,updated_at timestamptz,updated_by text,version int DEFAULT 1);
 CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic bool,created_by text,created_name text);
 CREATE TABLE crm_opportunities(id uuid PRIMARY KEY,number bigint GENERATED ALWAYS AS IDENTITY,type_id bigint,title text,customer_id bigint,customer_name text,company_id int,status text DEFAULT 'open',notes text,created_by text,updated_by text,commercial jsonb);
 CREATE TABLE crm_task_opportunities(task_id bigint UNIQUE,opportunity_id uuid,created_by text);
 CREATE TABLE crm_proposals(id uuid PRIMARY KEY,opportunity_id uuid,type_id bigint,title text,status text DEFAULT 'pending',document jsonb,names jsonb,total_cents bigint,proposal_code text,version int DEFAULT 1,created_by text,updated_by text,updated_at timestamptz,created_at timestamptz DEFAULT now());
 CREATE TABLE crm_proposal_workflows(proposal_id uuid PRIMARY KEY,state text DEFAULT 'creating',customer_state text);
 CREATE TABLE crm_order_links(proposal_id uuid,company_id int,order_id bigint);
 CREATE TABLE crm_proposal_types(id bigint,opportunity_type_id bigint,code text,active bool);INSERT INTO crm_proposal_types VALUES(2,1,'MCA',true);
 CREATE TABLE m8_order_type_catalog(id bigint,name text,active bool);INSERT INTO m8_order_type_catalog VALUES(2,'MCA - Manutenção Corretiva Avulsa',true);
 CREATE TABLE crm_proposal_order_types(proposal_type_id bigint,m8_order_type_id bigint);INSERT INTO crm_proposal_order_types VALUES(2,2);
 CREATE TABLE crm_proposal_email_settings(id int PRIMARY KEY CHECK(id=1),document jsonb,updated_by text,updated_at timestamptz);INSERT INTO crm_proposal_email_settings VALUES(1,'{}',NULL,now());
 CREATE TABLE crm_proposal_email_attempts(proposal_id uuid,state text);
 CREATE TABLE crm_proposal_attachments(id uuid,proposal_id uuid);
 CREATE TABLE crm_events(opportunity_id uuid,proposal_id uuid,actor text,action text,details jsonb);
 CREATE TABLE service_order_registries(id bigint,name text,kind text,active bool);INSERT INTO service_order_registries VALUES(18,'LIBERADO PARA FATURAMENTO','flow-statuses',true),(1,'A vista','payment-terms',true);
 CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,numero_sequencia bigint,status text,status_lancamento_id bigint,status_lancamento_nome text,cliente_id bigint,cliente_nome text,produto_equipamento_id bigint,equipamento text);
 INSERT INTO m8_ordens_servico VALUES(1,100,100,'Pendente',7,'Conferido',99,'Cliente',555,'Compressor'),(2,100,100,'Pendente',7,'Conferido',98,'Outro',556,'Outro');
 CREATE TABLE web_service_flow_owners(flow_status_id bigint,area text);INSERT INTO web_service_flow_owners VALUES(18,'Faturamento');
 CREATE TABLE web_service_flow_recipients(area text,recipient text);INSERT INTO web_service_flow_recipients VALUES('Faturamento','billing');
 CREATE TABLE web_user_access(email text,enabled bool,display_name text,m8_employee_id bigint,phone text);INSERT INTO web_user_access VALUES('seller',true,'Vendedor',1,'123'),('billing',true,'Faturamento',2,'123');
 CREATE TABLE web_customer_registry(person_id bigint,company_id int,seller_user text,sellers jsonb);INSERT INTO web_customer_registry VALUES(99,1,'seller','[]');
 CREATE TABLE web_order_task_actions(name text,created_by text);
 CREATE TABLE web_service_schedules(id int,company_id int,order_id bigint);
 CREATE TABLE web_service_operations(id uuid,schedule_id int);
 CREATE TABLE web_sales_visits(id uuid,status text,purpose_id bigint);
 CREATE TABLE web_sales_visit_purposes(id bigint,name text);`);
 for(const file of ['148_commercial_task_continuity','150_planning_process_assignee','154_crm_closings','155_closing_task_continuity','156_cancelled_commercial_tasks','158_closing_primary_task'])await db.exec(readFileSync(`sql/${file}.sql`,'utf8'));
 const task=(await db.query<any>("INSERT INTO web_tasks(source_key,title,origin,assigned_to,order_company,order_id) VALUES('manual:order-report-task:1','Gerar fechamento','Revisão de Relatório','seller',1,100) RETURNING id::text")).rows[0];
 const id=randomUUID(),source={draft:{...emptyDraft(),company:'1',customer:'99',type:'2',equipment:'555',payment:'1'},names:{customer:'Cliente',equipment:'Compressor'}};
 const raw={id,company:1,orderId:100,title:'Fechamento teste',notes:'Correção conforme relatório',origin:'Revisão de Relatório'};
 async function create(input=raw,scope=''){await db.exec('BEGIN');try{const result=await insertClosing({query},input,'seller',source,task.id,scope);await db.exec('COMMIT');return result;}catch(e){await db.exec('ROLLBACK');throw e;}}
 await assert.rejects(create(raw,'another'),/outro vendedor/);
 assert.equal((await db.query('SELECT * FROM crm_proposals')).rows.length,0);
 const closing=await create();assert.equal(closing.taskId,task.id);
 assert.equal((await create()).id,id);
 const getTask=async()=>(await db.query<any>('SELECT * FROM web_tasks WHERE id=$1',[task.id])).rows[0];
 assert.match((await getTask()).source_status,/Em fechamento/);
 assert.equal((await db.query('SELECT * FROM web_tasks')).rows.length,1);
 assert.equal((await db.query<any>('SELECT commercial FROM crm_opportunities')).rows[0].commercial.sellerEmail,'seller');
 assert.equal((await scopedCrmDatabase('','both',true).query('SELECT * FROM crm_proposals')).rows.length,0);
 assert.equal((await scopedCrmDatabase('seller','both',true).query('SELECT * FROM crm_opportunities')).rows.length,0);
 assert.equal((await scopedCrmDatabase('seller').query('SELECT * FROM crm_proposals')).rows.length,1);
 await assert.rejects(db.query('INSERT INTO crm_order_links VALUES($1,1,999)',[id]),/não podem gerar/);
 // A task already belonging to the original CRM process retains its identity.
 const originalOpportunity=randomUUID();
 await db.query("INSERT INTO crm_opportunities(id,commercial) VALUES($1,'{}')",[originalOpportunity]);
 await db.query('UPDATE crm_task_opportunities SET opportunity_id=$1 WHERE task_id=$2',[originalOpportunity,task.id]);
 await db.query("UPDATE web_tasks SET source_key='manual:crm-opportunity:'||$1::text WHERE id=$2",[originalOpportunity,task.id]);
 await db.query('SELECT refresh_commercial_task($1)',[originalOpportunity]);
 assert.match((await getTask()).source_status,/Em fechamento/);
 assert.equal((await db.query('SELECT * FROM web_tasks')).rows.length,1);

 const confirmation={paymentConfirmed:true,payment:'1',approver:'Cliente',notes:'Liberado'};
 const input={id,version:1,confirmation};let requests:any[]=[];let remoteFlow=7;
 const orderResponse=(path:string,flow:number)=>[{id:new URL('https://m8.test'+path).searchParams.get('Id'),clienteId:99,status:'Pendente',statusLancamentoId:flow}];
 const session=async(company:number)=>{assert.equal(company,1);return async(path:string,body?:unknown,method?:string)=>{requests.push({path,body,method});if(body){remoteFlow=18;return {};}return orderResponse(path,remoteFlow);};};
 await assert.rejects(finalizeClosing(input,'seller',session as any),/Envie o fechamento/);
 for(const [state,label] of [['in_review','Em Revisão'],['reviewed','Aguardando Envio de fechamento'],['sent','Enviado ao Cliente']]){await db.query('UPDATE crm_proposal_workflows SET state=$2 WHERE proposal_id=$1',[id,state]);assert.match((await getTask()).source_status,new RegExp(label));}
 await assert.rejects(finalizeClosing({...input,confirmation:{...confirmation,paymentConfirmed:false}},'seller',session as any),/Confirme/);
 assert.equal(requests.length,0);
 const failure=async()=>async(path:string,body?:unknown)=>{if(body){remoteFlow=18;throw new M8RequestError('timeout',true);}return orderResponse(path,remoteFlow);};
 await assert.rejects(finalizeClosing(input,'seller',failure as any),/timeout/);
 assert.equal((await db.query<any>('SELECT state FROM crm_closings')).rows[0].state,'uncertain');
 assert.equal((await db.query<any>('SELECT status FROM crm_proposals')).rows[0].status,'pending');
 await finalizeClosing(input,'seller',session as any);
 assert.equal(requests.length,1);assert.equal(requests[0].body,undefined,'uncertain write must be reconciled by GET only');
 assert.equal((await db.query('SELECT * FROM crm_order_links')).rows.length,0);
 assert.equal((await db.query<any>('SELECT status_lancamento_id FROM m8_ordens_servico WHERE company_id=2')).rows[0].status_lancamento_id,7);
 assert.equal((await getTask()).assigned_to,'billing');assert.match((await getTask()).source_status,/Liberado para Faturamento/);assert.notEqual((await getTask()).status,'completed');
 const n=(await db.query('SELECT * FROM crm_events')).rows.length;
 await finalizeClosing(input,'seller',session as any);assert.equal((await db.query('SELECT * FROM crm_events')).rows.length,n);
 await db.exec("UPDATE m8_ordens_servico SET status='Processado' WHERE company_id=1");assert.equal((await getTask()).status,'completed');
 assert.ok((await db.query<any>('SELECT * FROM web_task_process_stages WHERE task_id=$1',[task.id])).rows.length>=5);
 const settings=await proposalEmailSettings(true);assert.match(settings.subject,/Fechamento/);
 await saveProposalEmailSettings({...settings,subject:'Fechamento personalizado'},'seller',true);
 assert.equal((await proposalEmailSettings(true)).subject,'Fechamento personalizado');assert.notEqual((await proposalEmailSettings()).subject,'Fechamento personalizado');
 assert.equal(fillCustomerEmail('{fechamento} / {os}',{fechamento:'MCA1',os:'100'}),'MCA1 / 100');
 const process={kind:'proposal',closing:true,id,stage:'creating',href:'/crm/fechamentos/'+id};
 assert.equal(taskMacroStage({source_key:'manual:order-report-task:1',order_id:100,processes:[process]}),'closing');
 assert.equal(taskProcessLinks({order_id:100,processes:[process]})[0].href,process.href);
 // Manual creation keeps the original OS type untouched and offers only MCA in the closing.
 await db.exec("INSERT INTO m8_ordens_servico VALUES(1,101,101,'Pendente',7,'Conferido',99,'Cliente',555,'Compressor')");
 const manualId=randomUUID();await db.exec('BEGIN');const manual=await insertClosing({query},{...raw,id:manualId,orderId:101,origin:'Atendimento Emergencial'},'seller',{...source,draft:{...source.draft,type:'4'}});await db.exec('COMMIT');
 assert.notEqual(manual.taskId,task.id);assert.equal((await db.query<any>('SELECT document FROM crm_proposals WHERE id=$1',[manualId])).rows[0].document.type,'2');
 await db.query("UPDATE crm_proposal_workflows SET state='sent' WHERE proposal_id=$1",[manualId]);
 const manualInput={id:manualId,version:1,confirmation};
 await assert.rejects(finalizeClosing({...manualInput,version:99},'seller',session as any),/Atualize/);
 const rejected=async()=>async(path:string,body?:unknown)=>{if(body)throw new M8RequestError('Recusado',false);return orderResponse(path,7);};
 await assert.rejects(finalizeClosing(manualInput,'seller',rejected as any),/Recusado/);assert.equal((await db.query<any>('SELECT state FROM crm_closings WHERE proposal_id=$1',[manualId])).rows[0].state,'draft');
 const writes:any[]=[];
 const success=async()=>async(path:string,body?:unknown,method?:string)=>{if(body)writes.push({path,body,method});return orderResponse(path,7);};
 await finalizeClosing(manualInput,'seller',success as any);
 assert.deepEqual(writes,[{path:'/v1/assistenciatecnica/ordemservico/101/statusfluxo',body:{statusFluxoId:18},method:'PATCH'}]);
 assert.equal((await db.query('SELECT * FROM crm_order_links')).rows.length,0);
 assert.equal((await db.query<any>("SELECT * FROM web_task_process_stages WHERE task_id=$1 AND label LIKE '%Conferido%'",[manual.taskId])).rows.length,0);

 await assert.rejects(cancelClosing({id:manualId,version:2,reason:'  '},'seller'),/Justificativa/);
 await assert.rejects(cancelClosing({id:manualId,version:99,reason:'Cliente desistiu'},'seller'),/Atualize/);
 const erpBefore=(await db.query<any>('SELECT status,status_lancamento_id FROM m8_ordens_servico WHERE company_id=1 AND id_m8=101')).rows[0];
 await cancelClosing({id:manualId,version:2,reason:'Cliente desistiu'},'seller');
 assert.equal((await db.query<any>('SELECT status FROM crm_proposals WHERE id=$1',[manualId])).rows[0].status,'cancelled');
 assert.deepEqual((await db.query<any>('SELECT status,status_lancamento_id FROM m8_ordens_servico WHERE company_id=1 AND id_m8=101')).rows[0],erpBefore);
 assert.equal((await db.query<any>("SELECT details->>'reason' reason FROM crm_events WHERE proposal_id=$1 AND action='closing_cancelled'",[manualId])).rows[0].reason,'Cliente desistiu');

 }finally{g.historyPool=old;await db.close();}
});
