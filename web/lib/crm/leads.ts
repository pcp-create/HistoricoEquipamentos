import 'server-only';
import {database} from '../db';
import {Forbidden} from '../auth';
import {canManageVisits} from '../access-roles';
import {canOpenPath,userModules} from '../user-modules';
import {storeContact} from '../visits/contacts';
import {CrmError,text,uuid} from './model';

/** Create a CRM lead without scheduling a visit or creating a visit task. */
export async function createLead(b:any,email:string,pool:any=database()) {
  email=email.toLowerCase();
  const id=uuid(b.id), name=text(b.name,180,true,'Nome do Lead'), city=text(b.city,150,true,'Cidade');
  const uf=text(b.uf,2,true,'UF').toUpperCase(), address=text(b.address??'',300,false,'Endereço');
  if(!'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ').includes(uf))throw new CrmError('UF inválida.');
  const owner=text(b.owner??'',254,false,'Responsável').toLowerCase()||email;
  const contact=text(b.contact??'',160,false,'Contato'),phone=text(b.phone??'',40,false,'Telefone');
  if((contact||phone)&&(!contact||!/^[+()\d\s.-]{8,40}$/.test(phone)))throw new CrmError('Informe o nome e um telefone válido do contato.');
  if(b.location!=null){const {latitude,longitude}=b.location;if(typeof latitude!=='number'||!Number.isFinite(latitude)||Math.abs(latitude)>85||typeof longitude!=='number'||!Number.isFinite(longitude)||Math.abs(longitude)>180)throw new CrmError('Localização do Lead inválida.');}
  const c=await pool.connect();
  try {
    await c.query('BEGIN READ WRITE');
    const actor=(await c.query('SELECT * FROM web_user_access WHERE email=$1',[email])).rows[0];
    if(!actor?.enabled||!canOpenPath(userModules(actor),'/crm'))throw new Forbidden();
    if(owner!==email&&!canManageVisits(actor))throw new Forbidden();
    if(!(await c.query('SELECT 1 FROM web_user_access WHERE email=$1 AND enabled',[owner])).rows.length)throw new CrmError('Selecione um responsável ativo.');
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['crm-lead:'+id]);
    const existing=(await c.query('SELECT id,name,owner FROM web_sales_leads WHERE id=$1',[id])).rows[0];
    if(existing){if(existing.owner!==owner)throw new Forbidden();await c.query('COMMIT');return existing;}
    await c.query('INSERT INTO web_sales_leads(id,owner,name,city,uf,address) VALUES($1,$2,$3,$4,$5,$6)',[id,owner,name,city,uf,address]);
    if(b.location)await c.query('INSERT INTO web_sales_customer_locations(customer_key,latitude,longitude,updated_by) VALUES($1,$2,$3,$4)',['lead:'+id,b.location.latitude,b.location.longitude,email]);
    if(contact)await storeContact(c,'lead:'+id,{name:contact,phone},email);
    await c.query('COMMIT');
    return {id,name,owner,contact,phone};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
