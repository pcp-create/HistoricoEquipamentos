import 'server-only';
import {database} from '../db';
import {accessRecord} from '../admin-store';
import {Forbidden} from '../auth';
import {hasJob} from '../user-modules';
import {priceManager} from './price-manager';
import {uuid} from './model';

export function restrictedCrmSeller(profile:any){return hasJob(profile,'seller')&&!priceManager(profile);}
export async function crmSellerScope(email:string){return restrictedCrmSeller(await accessRecord(email))?email.toLowerCase():'';}
// Explicit portal responsibility wins; legacy proposals resolve their M8 seller,
// and drafts without a seller inherit the opportunity's responsible seller.
export function sellerVisibilitySql(actor:string){
 const opportunity=`lower(btrim(o.commercial->>'sellerEmail'))=lower(${actor})`;
 const proposal=`CASE WHEN NULLIF(btrim(p.document->'commercial'->>'sellerEmail'),'') IS NOT NULL THEN lower(btrim(p.document->'commercial'->>'sellerEmail'))=lower(${actor}) WHEN NULLIF(btrim(p.document->>'seller'),'') IS NOT NULL THEN EXISTS(SELECT 1 FROM web_user_access seller_access WHERE lower(seller_access.email)=lower(${actor}) AND seller_access.m8_employee_id::text=p.document->>'seller') ELSE ${opportunity} END`;
 return {opportunity,proposal};
}
export function scopedCrmDatabase(seller='',kind:'both'|'opportunities'|'proposals'='both'){
 const db=database();
 return {async query<T extends import('pg').QueryResultRow=any>(sql:string,args:any[]=[]){
  if(!seller)return db.query<T>(sql,args);
  const predicate=sellerVisibilitySql('$'+(args.length+1));
  const parts=[];
  if(kind!=='proposals')parts.push(`crm_opportunities AS (SELECT o.* FROM public.crm_opportunities o WHERE ${predicate.opportunity})`);
  if(kind!=='opportunities')parts.push(`crm_proposals AS (SELECT p.* FROM public.crm_proposals p JOIN public.crm_opportunities o ON o.id=p.opportunity_id WHERE ${predicate.proposal})`);
  const cte='WITH '+parts.join(', ');
  return db.query<T>(cte+(/^\s*WITH\s/i.test(sql)?', '+sql.replace(/^\s*WITH\s/i,''):' '+sql),[...args,seller]);
 }};
}
export async function assertCrmVisibility(kind:'opportunity'|'proposal',id:string,seller:string){
 if(!seller)return;
 uuid(id);
 const table=kind==='proposal'?'crm_proposals':'crm_opportunities';
 if(!(await scopedCrmDatabase(seller,kind==='proposal'?'proposals':'opportunities').query(`SELECT id FROM ${table} WHERE id=$1`,[id])).rows.length)throw new Forbidden();
}
