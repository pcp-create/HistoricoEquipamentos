import 'server-only';
import {Forbidden} from '../auth';
import {randomUUID} from 'node:crypto';
import {database} from '../db';
import {allowedTaskAttachment,taskAttachmentTypeMessage} from '../tasks/attachment-types';
import {CrmError,uuid} from './model';

import {proposalAttachmentMaxBytes,proposalAttachmentMaxCount,proposalAttachmentChunkBytes} from './attachment-limits';
export {proposalAttachmentMaxBytes} from './attachment-limits';
export async function proposalAttachments(proposalId:string){
 const id=uuid(proposalId),db=database();
 if(!(await db.query('SELECT 1 FROM crm_proposals WHERE id=$1',[id])).rows.length)throw new CrmError('Proposta não encontrada.');
 return (await db.query(`SELECT a.id,a.filename,octet_length(a.content)::int size,a.created_at,COALESCE(NULLIF(trim(u.display_name),''),a.created_by) created_name FROM crm_proposal_attachments a LEFT JOIN web_user_access u ON u.email=a.created_by WHERE a.proposal_id=$1 ORDER BY a.created_at DESC,a.id DESC`,[id])).rows;
}
export async function proposalAttachment(proposalId:string,attachmentId:string){
 const row=(await database().query('SELECT filename,content FROM crm_proposal_attachments WHERE proposal_id=$1 AND id=$2',[uuid(proposalId),uuid(attachmentId)])).rows[0];
 if(!row)throw new CrmError('Anexo não encontrado.');return row;
}
export async function addProposalAttachment(proposalId:string,file:File,actor:string){
 const id=uuid(proposalId),name=file.name.replace(/[\x00-\x1f\x7f/\\]/g,'_').trim();
 if(!name||name.length>180)throw new CrmError('Informe um nome de arquivo com até 180 caracteres.');
 if(!allowedTaskAttachment(name))throw new CrmError(taskAttachmentTypeMessage);
 if(!file.size||file.size>proposalAttachmentMaxBytes)throw new CrmError('Envie um arquivo não vazio de até 10 MB.');
 const bytes=Buffer.from(await file.arrayBuffer()),db=database(),c=await db.connect();
 try{await c.query('BEGIN READ WRITE');
  const proposal=(await c.query('SELECT id,opportunity_id FROM crm_proposals WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!proposal)throw new CrmError('Proposta não encontrada.');
  if(Number((await c.query('SELECT count(*) n FROM crm_proposal_attachments WHERE proposal_id=$1',[id])).rows[0].n)>=proposalAttachmentMaxCount)throw new CrmError('Limite de 10 anexos por proposta.');
  const attachment=randomUUID();await c.query('INSERT INTO crm_proposal_attachments(id,proposal_id,filename,content,created_by) VALUES($1,$2,$3,$4,$5)',[attachment,id,name,bytes,actor]);
  await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,'attachment_added',$4::jsonb)",[proposal.opportunity_id,id,actor,JSON.stringify({id:attachment,filename:name})]);
  await c.query('COMMIT');return {id:attachment};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function removeProposalAttachment(proposalId:string,attachmentId:string,actor:string){
 const id=uuid(proposalId),attachment=uuid(attachmentId),c=await database().connect();
 try{await c.query('BEGIN READ WRITE');
  const proposal=(await c.query('SELECT id,opportunity_id FROM crm_proposals WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!proposal)throw new CrmError('Proposta não encontrada.');
  const row=(await c.query('DELETE FROM crm_proposal_attachments WHERE proposal_id=$1 AND id=$2 RETURNING filename',[id,attachment])).rows[0];
  if(!row)throw new CrmError('Anexo não encontrado.');
  await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,'attachment_removed',$4::jsonb)",[proposal.opportunity_id,id,actor,JSON.stringify({id:attachment,filename:row.filename})]);
  await c.query('COMMIT');return {ok:true};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

/** Persist chunks transactionally; the final ID is also the idempotency key. */
export async function addProposalAttachmentChunk(proposalId:string,file:File,actor:string,uploadId:string,offset:number,total:number){
 const proposal=uuid(proposalId),id=uuid(uploadId),name=file.name.replace(/[\x00-\x1f\x7f/\\]/g,'_').trim();
 if(!name||name.length>180||!allowedTaskAttachment(name))throw new CrmError(taskAttachmentTypeMessage);
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(total)||total<1||total>proposalAttachmentMaxBytes||!file.size||file.size>proposalAttachmentChunkBytes||offset+file.size>total)throw new CrmError('Envie um arquivo de até 10 MB.');
 const bytes=Buffer.from(await file.arrayBuffer()),c=await database().connect();
 try{
  await c.query('BEGIN READ WRITE');
  const p=(await c.query('SELECT opportunity_id FROM crm_proposals WHERE id=$1 FOR UPDATE',[proposal])).rows[0];if(!p)throw new CrmError('Proposta não encontrada.');
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);
  const done=(await c.query('SELECT proposal_id,created_by FROM crm_proposal_attachments WHERE id=$1',[id])).rows[0];
  if(done){if(done.proposal_id!==proposal||done.created_by!==actor)throw new Forbidden();await c.query('COMMIT');return {id,complete:true};}
  await c.query("DELETE FROM crm_attachment_uploads WHERE created_at<now()-interval '1 day'");
  let upload=(await c.query('SELECT * FROM crm_attachment_uploads WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!upload){
   if(offset!==0)throw new CrmError('Envio expirado. Selecione o arquivo novamente.');
   if(Number((await c.query('SELECT count(*) n FROM crm_attachment_uploads WHERE proposal_id=$1',[proposal])).rows[0].n)>=10)throw new CrmError('Há muitos envios incompletos. Tente novamente mais tarde.');
   await c.query('INSERT INTO crm_attachment_uploads(id,proposal_id,actor,filename,total_size,content) VALUES($1,$2,$3,$4,$5,$6)',[id,proposal,actor,name,total,Buffer.alloc(0)]);
   upload={proposal_id:proposal,actor,filename:name,total_size:total,content:Buffer.alloc(0)};
  }
  if(upload.proposal_id!==proposal||upload.actor!==actor)throw new Forbidden();
  if(upload.filename!==name||upload.total_size!==total)throw new CrmError('Dados do arquivo mudaram. Reinicie o envio.');
  const previous=Buffer.from(upload.content);
  if(offset<previous.length&&previous.subarray(offset,offset+bytes.length).equals(bytes)){await c.query('COMMIT');return {complete:false};}
  if(offset!==previous.length)throw new CrmError('Parte do arquivo fora de sequência. Reinicie o envio.');
  if(Number((await c.query('SELECT count(*) n FROM crm_proposal_attachments WHERE proposal_id=$1',[proposal])).rows[0].n)>=proposalAttachmentMaxCount)throw new CrmError('Limite de 10 anexos por proposta.');
  const content=Buffer.concat([previous,bytes]);
  if(content.length===total){
   await c.query('INSERT INTO crm_proposal_attachments(id,proposal_id,filename,content,created_by) VALUES($1,$2,$3,$4,$5)',[id,proposal,name,content,actor]);
   await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,'attachment_added',$4::jsonb)",[p.opportunity_id,proposal,actor,JSON.stringify({id,filename:name})]);
   await c.query('DELETE FROM crm_attachment_uploads WHERE id=$1',[id]);
  }else await c.query('UPDATE crm_attachment_uploads SET content=$2 WHERE id=$1',[id,content]);
  await c.query('COMMIT');return {id:content.length===total?id:undefined,complete:content.length===total};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
