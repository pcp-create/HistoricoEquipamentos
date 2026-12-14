import 'server-only';
import {orderClosingTask} from './completion-policy';
import {opportunityStageSinceSql,proposalStageSinceSql,closingAwareProposalStatusSql} from '../crm/stage-sql';
import {commercialSource} from './process-flow';
import {stageLimit} from '../crm/stage-limits';
import {processDeadline,deadlineDay} from './deadline';
export async function hydrateProcessDeadlines(db:any,tasks:any[]){
 for(const task of tasks.filter(t=>!t.redacted&&orderClosingTask(t))){
  task.process_deadline_managed=true;task.deadline_clock='business';task.due_at=processDeadline(task.created_at,2880);task.due_date=deadlineDay(task.due_at);
 }
 const managed=tasks.filter(t=>!t.redacted&&t.process_managed&&!orderClosingTask(t));
 if(!managed.length)return;
 const processes=managed.flatMap(t=>t.processes||[]);
 const ids=(kind:string)=>[...new Set(processes.filter((p:any)=>p.kind===kind).map((p:any)=>p.id))];
 const [settings,opportunities,proposals,orders,visits]=await Promise.all([
  db.query('SELECT limits FROM crm_stage_limit_settings WHERE id=1'),
  ids('opportunity').length?db.query(`SELECT o.id::text,o.status,o.commercial,${opportunityStageSinceSql} stage_since FROM crm_opportunities o WHERE o.id=ANY($1::uuid[])`,[ids('opportunity')]):{rows:[]},
  ids('proposal').length?db.query(`SELECT p.id::text,${closingAwareProposalStatusSql} status,${proposalStageSinceSql} stage_since,pt.creation_limit_minutes,o.status opportunity_status FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id LEFT JOIN crm_proposal_types pt ON pt.id=p.type_id LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id WHERE p.id=ANY($1::uuid[])`,[ids('proposal')]):{rows:[]},
  ids('order').length?db.query(`SELECT os.company_id||':'||os.id_m8 id,os.status,period.entered_at,period.historical_start_unknown,d.limit_minutes,d.clock FROM m8_ordens_servico os LEFT JOIN web_service_flow_periods period ON period.company_id=os.company_id AND period.order_id=os.id_m8 AND period.exited_at IS NULL LEFT JOIN web_service_flow_deadlines d ON d.flow_status_id=os.status_lancamento_id WHERE os.company_id||':'||os.id_m8=ANY($1::text[])`,[ids('order')]):{rows:[]},
  ids('visit').length?db.query('SELECT id::text,scheduled_at,status FROM web_sales_visits WHERE id=ANY($1::uuid[])',[ids('visit')]):{rows:[]},
 ]);
 const limits=settings.rows[0]?.limits||{};
 for(const task of managed){
  task.process_deadline_managed=true;task.due_at=null;task.due_date=null;task.deadline_start_unknown=false;

  const ps=task.processes||[];let deadlines:{at:string;clock:string}[]=[];
  const os=ps.filter((p:any)=>p.kind==='order');
  if(os.length){
   for(const process of os){const row=orders.rows.find((o:any)=>o.id===process.id);if(!row)continue; task.stage_since=row.entered_at;task.stage_start_unknown=row.historical_start_unknown;if(['Processado','Processada','Cancelado','Cancelada'].includes(row.status))continue;
    const due=processDeadline(row.entered_at,row.limit_minutes,row.clock||'business');if(due){deadlines.push({at:due,clock:row.clock||'business'});task.deadline_start_unknown ||= row.historical_start_unknown;}
   }
  }else{
   const active=ps.filter((p:any)=>p.kind==='proposal'&&!['cancelled','lost','not_selected'].includes(p.stage));
   const ownProposal=commercialSource(task.source_key).proposalId;
   const process=ps.find((p:any)=>p.kind==='proposal'&&p.id===ownProposal)||active.at(-1)||ps.filter((p:any)=>p.kind==='proposal').at(-1)||ps.find((p:any)=>p.kind==='opportunity');
   if(process){const kind=process.kind as 'proposal'|'opportunity';const row=(kind==='proposal'?proposals:opportunities).rows.find((r:any)=>r.id===process.id);
    if(row){task.stage_since=row.stage_since;task.stage_start_unknown=false;const due=processDeadline(row.stage_since,stageLimit(kind,row,limits),kind==='proposal'&&row.status==='negotiation'?'elapsed':'business');if(due)deadlines=[{at:due,clock:kind==='proposal'&&row.status==='negotiation'?'elapsed':'business'}];}
   }else{const visit=visits.rows.find((v:any)=>ps.some((p:any)=>p.kind==='visit'&&p.id===v.id));if(visit?.status==='scheduled'&&visit.scheduled_at)deadlines=[{at:new Date(visit.scheduled_at).toISOString(),clock:'elapsed'}];}
  }
  if(task.status==='completed')continue;
  const first=deadlines.sort((a,b)=>a.at.localeCompare(b.at))[0];task.due_at=first?.at||null;task.deadline_clock=first?.clock||null;task.due_date=deadlineDay(task.due_at);
 }
}
