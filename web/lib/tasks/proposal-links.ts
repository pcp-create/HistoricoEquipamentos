import {crmSellerScope,sellerVisibilitySql} from '../crm/visibility';
/** Hydrate only visible opportunity tasks and respect CRM seller visibility. */
export async function taskProposalLinks(db:any,tasks:any[],email:string){
 const selected=tasks.filter(t=>!t.redacted&&/^manual:crm-(opportunity|visit):[0-9a-f-]{36}$/i.test(t.source_key||''));
 if(!selected.length)return;
 const ids=[...new Set(selected.map(t=>t.source_key.split(':')[2]))];
 const scope=await crmSellerScope(email);
 const rows=(await db.query(`SELECT p.id::text,p.title,p.opportunity_id::text FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id WHERE o.id=ANY($1::uuid[]) AND ($2::text IS NULL OR ${sellerVisibilitySql('$2').proposal}) ORDER BY p.created_at,p.id`,[ids,scope||null])).rows;
 for(const task of selected)task.linked_proposals=rows.filter((p:any)=>p.opportunity_id===task.source_key.split(':')[2]).map((p:any)=>({id:p.id,title:p.title}));
}
