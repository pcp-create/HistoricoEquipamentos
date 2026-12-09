import 'server-only';
import {commercialSource,processLabels,nativeProcess} from './process-flow';
import {crmSellerScope,sellerVisibilitySql} from '../crm/visibility';
import {proposalDisplayStatusSql} from '../crm/stage-sql';

/** Batched and live: never copy CRM states into an independently editable task stage. */
export async function hydrateTaskProcesses(db:any,tasks:any[],email:string){
 const visible=tasks.filter(t=>!t.redacted);
 if(!visible.length)return;
 const links=(await db.query(`SELECT task_id::text,opportunity_id::text FROM crm_task_opportunities WHERE task_id=ANY($1::bigint[]) UNION SELECT t.id::text,p.opportunity_id::text FROM web_tasks t JOIN crm_order_links l ON l.order_id=t.order_id AND l.company_id=t.order_company JOIN crm_proposals p ON p.id=l.proposal_id WHERE t.id=ANY($1::bigint[])`,[visible.map(t=>String(t.id))])).rows;
 const visitIds=visible.map(t=>nativeProcess(t)).filter(p=>p?.kind==='visit').map(p=>p!.id);
 const visits=visitIds.length?(await db.query('SELECT v.id::text,v.status,p.name purpose FROM web_sales_visits v LEFT JOIN web_sales_visit_purposes p ON p.id=v.purpose_id WHERE v.id=ANY($1::uuid[])',[visitIds])).rows:[];
 const sources=visible.map(t=>({task:t,...commercialSource(t.source_key),linked:links.filter((l:any)=>l.task_id===String(t.id)).map((l:any)=>l.opportunity_id)}));
 const oids=[...new Set(sources.flatMap(s=>[s.opportunityId,...s.linked].filter(Boolean)))];
 const pids=[...new Set(sources.map(s=>s.proposalId).filter(Boolean))];
 const scope=await crmSellerScope(email);
 const opportunities=oids.length?(await db.query(`SELECT o.id::text,o.number,o.status,o.commercial->>'stage' stage FROM crm_opportunities o WHERE o.id=ANY($1::uuid[]) AND ($2::text IS NULL OR ${sellerVisibilitySql('$2').opportunity})`,[oids,scope||null])).rows:[];
 const proposals=oids.length||pids.length?(await db.query(`SELECT p.id::text,p.opportunity_id::text,p.title,p.proposal_code,${proposalDisplayStatusSql} stage FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id WHERE (p.id=ANY($1::uuid[]) OR p.opportunity_id=ANY($2::uuid[])) AND ($3::text IS NULL OR ${sellerVisibilitySql('$3').proposal}) ORDER BY p.created_at,p.id`,[pids,oids,scope||null])).rows:[];
 for(const s of sources){
  const ids=[s.opportunityId,...s.linked].filter(Boolean);
  s.task.process_managed=!!(ids.length||s.proposalId);
  const os=opportunities.filter((o:any)=>ids.includes(o.id));
  const ps=proposals.filter((p:any)=>p.id===s.proposalId||ids.includes(p.opportunity_id));
  s.task.processes=[...os.map((o:any)=>({kind:'opportunity',id:o.id,title:`OP-${o.number}`,stage:o.status==='open'?o.stage||'prospecting':o.status,href:`/crm?tab=opportunities&opportunity=${o.id}`})),...ps.map((p:any)=>({kind:'proposal',id:p.id,title:p.proposal_code||p.title,stage:p.stage,href:`/crm/propostas/${p.id}`}))];
  const native=nativeProcess(s.task);
  if(native){if(native.kind==='visit')native.stage=visits.find((v:any)=>v.id===native.id)?.purpose||visits.find((v:any)=>v.id===native.id)?.status||native.stage;else if(native.stage==='reviewed')native.stage='reviewed_operation';s.task.processes.unshift(native);s.task.process_managed=true;}
  s.task.process_label=s.task.processes.map((p:any)=>`${p.title}: ${processLabels[p.stage]||p.stage}`).join(' · ');
  if(ids.length && s.task.source_status && s.task.source_status!=="manual")s.task.process_label=s.task.source_status;

 }
}
export async function taskHasCommercialProcess(db:any,task:any){
 const source=commercialSource(task.source_key);
 if(task.source_key?.startsWith('manual:merged-process:')||source.opportunityId||source.proposalId||nativeProcess(task))return true;
 return !!(await db.query(`SELECT 1 FROM crm_task_opportunities WHERE task_id=$1 UNION ALL SELECT 1 FROM web_tasks t JOIN crm_order_links l ON l.order_id=t.order_id AND l.company_id=t.order_company WHERE t.id=$1`,[task.id])).rows.length;
}
