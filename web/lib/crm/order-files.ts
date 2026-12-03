import 'server-only';
import {database} from '../db';
import {proposalPdf} from './pdf';
import {proposalPdfFilename} from './proposal-filename';
import {uploadOrderAttachment} from '../service-orders/attachments';
import {CrmError} from './model';
import {hydratePdfProductTaxes} from './product-taxes';
import {proposalAttachmentMaxBytes} from './attachment-limits';
export async function prepareOrderFiles(c:any,linkId:string,p:any,workflow:any,purchaseId:string){
 let document=p.document,names=p.names,pdf:Buffer;
 const sent=workflow.state==='sent'?(await c.query('SELECT pdf,document,names FROM crm_proposal_sent_revisions WHERE proposal_id=$1 AND revision=$2',[p.id,workflow.revision])).rows[0]:null;
 if(sent){document=sent.document;names=sent.names;pdf=Buffer.from(sent.pdf);}else{
  const customer=(await c.query('SELECT document,payload FROM m8_customer_directory WHERE person_id=$1 AND company_id=$2 LIMIT 1',[document.customer,document.company])).rows[0]||{};
  const equipment=document.equipment?(await c.query('SELECT name,model,serial FROM m8_equipment_catalog WHERE equipment_id=$1',[document.equipment])).rows[0]||{}:{};
  const codes=document.items.filter((i:any)=>i.kind==='material').map((i:any)=>i.code);
  const products=codes.length?(await c.query("SELECT product_id::text code,NULLIF(trim(payload->>'ncm'),'') ncm FROM m8_product_catalog WHERE company_id=$1 AND product_id=ANY($2::bigint[])",[document.company,codes])).rows:[];
  pdf=Buffer.from(await proposalPdf({...p,workflow,document:await hydratePdfProductTaxes(document)},customer,equipment,Object.fromEntries(products.map((r:any)=>[r.code,r.ncm]))));
 }
 const service=(await c.query("SELECT name FROM service_order_registries WHERE kind='service-types' AND id::text=$1",[document.serviceType])).rows[0];
 const filename=proposalPdfFilename({...p,document,names},service?.name||'');
 const files=[{kind:'proposal',filename,content:pdf}];
 if(purchaseId){const file=(await c.query('SELECT filename,content FROM crm_proposal_attachments WHERE proposal_id=$1 AND id=$2 FOR SHARE',[p.id,purchaseId])).rows[0];if(!file)throw new CrmError('O anexo do Pedido de Compras não está mais disponível. Anexe novamente.');files.push({kind:'purchase',filename:file.filename,content:Buffer.from(file.content)});}
 for(const file of files){if(!file.content.length||file.content.length>proposalAttachmentMaxBytes)throw new CrmError('O PDF ou Pedido de Compras excede 10 MB.');await c.query('INSERT INTO crm_order_files(link_id,kind,filename,content) VALUES($1,$2,$3,$4)',[linkId,file.kind,file.filename,file.content]);}
 await c.query('UPDATE crm_order_links SET attachments_pending=true WHERE id=$1',[linkId]);
}
export async function syncOrderFiles(link:any,order:string,upload=uploadOrderAttachment){
 const db=database(),files=(await db.query('SELECT * FROM crm_order_files WHERE link_id=$1 ORDER BY kind',[link.id])).rows;
 try{
  for(const file of files){const filename=file.filename.length>180?file.filename.slice(0,165)+(file.filename.match(/\.[a-z0-9]{1,12}$/i)?.[0]||''):file.filename;await upload(String(link.company_id),String(order),filename,Buffer.from(file.content),link.actor,undefined,proposalAttachmentMaxBytes);}
  const c=await db.connect();try{await c.query('BEGIN READ WRITE');await c.query('UPDATE crm_order_links SET attachments_pending=false,message=NULL WHERE id=$1',[link.id]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  return {attachmentsPending:false};
 }catch(error){
  const message='OS criada; anexos pendentes: '+(error instanceof Error?error.message:'Não foi possível confirmar os anexos no M8.');
  const c=await db.connect();try{await c.query('BEGIN READ WRITE');await c.query('UPDATE crm_order_links SET attachments_pending=true,message=$2 WHERE id=$1',[link.id,message]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  return {attachmentsPending:true,message};
 }
}
