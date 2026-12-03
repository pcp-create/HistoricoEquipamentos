import {crmSellerScope,assertCrmVisibility} from '@/lib/crm/visibility';
import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
import {CrmError} from '@/lib/crm/model';
import {addProposalAttachmentChunk,proposalAttachments,proposalAttachment,addProposalAttachment,removeProposalAttachment,proposalAttachmentMaxBytes} from '@/lib/crm/proposal-attachments';
import {taskAttachmentMime} from '@/lib/tasks/attachment-types';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function failure(error:unknown){return Response.json({error:error instanceof Unauthorized?'Sessão expirada.':error instanceof Forbidden?'Acesso não permitido.':error instanceof CrmError?error.message:'Não foi possível acessar os anexos.'},{status:error instanceof Unauthorized?401:error instanceof Forbidden?403:error instanceof CrmError?400:503,headers});}
export async function GET(request:Request){
 try{const user=await requireUser();const params=new URL(request.url).searchParams,proposal=params.get('proposal')||'',id=params.get('id');await assertCrmVisibility('proposal',proposal,await crmSellerScope(user.email));
  if(!id)return Response.json({rows:await proposalAttachments(proposal)},{headers});
  const file=await proposalAttachment(proposal,id),mime=taskAttachmentMime(file.filename),inline=mime.startsWith('image/')||mime==='application/pdf';
  const offset=params.get('offset');
  if(offset!==null){const start=Number(offset);if(!Number.isSafeInteger(start)||start<0||start>=file.content.length)throw new CrmError('Parte inválida.');return new Response(new Uint8Array(file.content.subarray(start,start+2*1024*1024)),{headers:{...headers,'Content-Type':'application/octet-stream'}});}
  return new Response(new Uint8Array(file.content),{headers:{...headers,'Content-Type':mime,'Content-Disposition':`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,'Content-Security-Policy':"sandbox; default-src 'none'"}});
 }catch(error){return failure(error);}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origem inválida.'},{status:403,headers});
 try{const user=await requireUser();if(Number(request.headers.get('content-length')||0)>proposalAttachmentMaxBytes+65536)throw new CrmError('Cada anexo pode ter até 10 MB.');
  const data=await request.formData(),file=data.get('file');if(!(file instanceof File))throw new CrmError('Selecione um arquivo.');
  await assertCrmVisibility('proposal',String(data.get('proposal')||''),await crmSellerScope(user.email));
  if(data.has('uploadId'))return Response.json(await addProposalAttachmentChunk(String(data.get('proposal')||''),file,user.email,String(data.get('uploadId')),Number(data.get('offset')),Number(data.get('total'))),{headers});
  return Response.json(await addProposalAttachment(String(data.get('proposal')||''),file,user.email),{headers});
 }catch(error){return failure(error);}
}
export async function DELETE(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origem inválida.'},{status:403,headers});
 try{const user=await requireUser(),params=new URL(request.url).searchParams;await assertCrmVisibility('proposal',params.get('proposal')||'',await crmSellerScope(user.email));return Response.json(await removeProposalAttachment(params.get('proposal')||'',params.get('id')||'',user.email),{headers});}
 catch(error){return failure(error);}
}
