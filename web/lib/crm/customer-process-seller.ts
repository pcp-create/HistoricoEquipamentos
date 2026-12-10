import 'server-only';
import {CrmError} from './model';

/** Use the same synchronized commercial source and precedence as the customer registry. */
export async function customerProcessSeller(db:any,company:number,customer:string){
 const registry=(await db.query(`SELECT seller_user,sellers,to_jsonb(r)->>'synced_at' AS synced_at FROM web_customer_registry r WHERE person_id=$1 AND company_id IN($2,1) ORDER BY (company_id=$2) DESC LIMIT 1`,[customer,company])).rows[0];
 let sellers=registry?.sellers||[];
 const available=(await db.query("SELECT to_regclass('public.m8_customer_commercial') AS relation")).rows[0]?.relation;
 if(available){
  const imported=(await db.query('SELECT sellers,synced_at FROM m8_customer_commercial WHERE person_id=$1',[customer])).rows[0];
  if(imported&&(!registry?.synced_at||new Date(imported.synced_at)>new Date(registry.synced_at)))sellers=imported.sellers||[];
 }
 const defaults=sellers.filter((s:any)=>s.padrao);
 const seller=defaults.length===1?defaults[0]:defaults.length===0&&sellers.length===1?sellers[0]:null;
 const users=registry?.seller_user
  ?(await db.query('SELECT email,display_name,m8_employee_id,phone FROM web_user_access WHERE lower(email)=lower($1) AND enabled',[registry.seller_user])).rows
  :seller?.vendedorId?(await db.query('SELECT email,display_name,m8_employee_id,phone FROM web_user_access WHERE m8_employee_id=$1 AND enabled',[seller.vendedorId])).rows:[];
 if(users.length!==1)throw new CrmError('Configure um vendedor responsável ativo e único no cadastro do cliente.');
 return users[0];
}
