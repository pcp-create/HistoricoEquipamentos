import {proposalAttachmentMaxBytes,proposalAttachmentChunkBytes} from './attachment-limits';
import {allowedTaskAttachment} from '../tasks/attachment-types';
export async function uploadProposalAttachment(proposal:string,file:File){
 if(!file.size||file.size>proposalAttachmentMaxBytes)throw Error('Selecione um arquivo de até 10 MB.');
 if(!allowedTaskAttachment(file.name))throw Error('Selecione uma imagem, PDF ou documento do Office.');
 const uploadId=crypto.randomUUID();let id='';
 for(let offset=0;offset<file.size;offset+=proposalAttachmentChunkBytes){
  const body=new FormData();body.set('proposal',proposal);body.set('file',file.slice(offset,offset+proposalAttachmentChunkBytes),file.name);body.set('uploadId',uploadId);body.set('offset',String(offset));body.set('total',String(file.size));
  const response=await fetch('/api/crm/attachments',{method:'POST',body}),result=await response.json().catch(()=>null);
  if(!response.ok||!result)throw Error(result?.error||'Não foi possível enviar o anexo.');
  if(result.complete)id=result.id;
 }
 if(!id)throw Error('O servidor não confirmou o arquivo completo.');return id;
}
