'use client';
import {useEffect,useRef,useState} from 'react';
import {FileText,Image as ImageIcon,Paperclip,Trash2,Upload} from 'lucide-react';
import {allowedTaskAttachment,taskAttachmentAccept} from '@/lib/tasks/attachment-types';
import './crm-proposal-attachments.css';

import {proposalAttachmentMaxBytes as maxBytes,proposalAttachmentMaxCount as maxCount,proposalAttachmentChunkBytes as chunkBytes} from '@/lib/crm/attachment-limits';
const address=(proposal:string,id?:string)=>'/api/crm/attachments?'+new URLSearchParams({proposal,...(id?{id}:{})});
const isImage=(filename:string)=>/\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(filename);
export default function CrmProposalAttachments({proposalId,onCountChange}:{proposalId:string;onCountChange?:(count:number)=>void}){
 const [rows,setRows]=useState<any[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const input=useRef<HTMLInputElement>(null);
 async function refresh(signal?:AbortSignal){const response=await fetch(address(proposalId),{cache:'no-store',signal}),body=await response.json();if(!response.ok)throw Error(body.error||'Não foi possível carregar os anexos.');setRows(body.rows);onCountChange?.(body.rows.length);}
 useEffect(()=>{const controller=new AbortController();setLoading(true);refresh(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});return()=>controller.abort()},[proposalId]);
 async function add(files:File[]){
  if(!files.length)return;setError('');setMessage('');
  if(files.some(file=>!file.size||file.size>maxBytes)){setError('Selecione arquivos não vazios de até 10 MB cada.');return;}
  if(files.some(file=>!allowedTaskAttachment(file.name))){setError('Selecione imagens, PDF ou arquivos do Word, Excel ou PowerPoint.');return;}
  if(rows.length+files.length>maxCount){setError('A proposta pode ter até 10 anexos.');return;}
  setBusy(true);let uploaded=0;
  try{for(const file of files){const uploadId=crypto.randomUUID();for(let offset=0;offset<file.size;offset+=chunkBytes){const body=new FormData();body.set('proposal',proposalId);body.set('file',file.slice(offset,offset+chunkBytes),file.name);body.set('uploadId',uploadId);body.set('offset',String(offset));body.set('total',String(file.size));const response=await fetch('/api/crm/attachments',{method:'POST',body}),result=await response.json().catch(()=>null);if(!response.ok||!result)throw Error(result?.error||'Não foi possível enviar o anexo.');if(offset+chunkBytes>=file.size&&!result.complete)throw Error('O servidor não confirmou o arquivo completo.');}uploaded++;}setMessage(uploaded===1?'Anexo adicionado.':`${uploaded} anexos adicionados.`);}
  catch(e){setError((uploaded?`${uploaded} arquivo(s) enviado(s). `:'')+(e as Error).message);}
  finally{try{await refresh()}catch(e){setError((e as Error).message)}setBusy(false)}
 }
 async function downloadLarge(row:any){
  if(busy)return;setBusy(true);setError('');
  try{const chunks:BlobPart[]=[];for(let offset=0;offset<row.size;offset+=chunkBytes){const r=await fetch(address(proposalId,row.id)+'&offset='+offset);if(!r.ok)throw Error('Não foi possível baixar o anexo.');const bytes=await r.arrayBuffer();if(bytes.byteLength!==Math.min(chunkBytes,row.size-offset))throw Error('Download incompleto. Tente novamente.');chunks.push(bytes);}const url=URL.createObjectURL(new Blob(chunks)),a=document.createElement('a');a.href=url;a.download=row.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function remove(row:any){if(!window.confirm(`Remover o anexo “${row.filename}”?`))return;setBusy(true);setError('');setMessage('');try{const response=await fetch(address(proposalId,row.id),{method:'DELETE'}),result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível remover o anexo.');await refresh();setMessage('Anexo removido.');}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <section className="crm-proposal-attachments" aria-label="Anexos da proposta">
  <div className="crm-attachments-heading"><div><h2>Anexos da proposta</h2><p>Guarde imagens e documentos relacionados a esta proposta.</p></div><button type="button" className="crm-attachments-upload" disabled={busy||loading||rows.length>=maxCount} onClick={()=>input.current?.click()}><Upload size={17}/>{busy?'Processando…':'Adicionar arquivos'}</button><input ref={input} type="file" aria-label="Selecionar arquivos da proposta" multiple accept={taskAttachmentAccept} hidden onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';void add(files)}}/></div>
  <p className="crm-attachments-hint">Até 10 arquivos de 10 MB cada. Os anexos ficam no CRM e não são incluídos automaticamente no PDF ou no e-mail.</p>
  {error&&<p role="alert" className="crm-attachments-error">{error}</p>}{message&&<p role="status" className="crm-attachments-message">{message}</p>}
  {loading?<p>Carregando anexos…</p>:!rows.length?<div className="crm-attachments-empty"><Paperclip size={24}/><strong>Nenhum anexo adicionado</strong><span>Adicione imagens ou documentos para manter as informações junto à proposta.</span></div>:<div className="crm-attachments-list">{rows.map(row=><article key={row.id} className="crm-attachments-item"><a href={address(proposalId,row.id)} onClick={e=>{if(row.size>3*1024*1024){e.preventDefault();void downloadLarge(row)}}} target="_blank" rel="noreferrer" className="crm-attachments-file">{isImage(row.filename)?<ImageIcon size={20}/>:<FileText size={20}/>}<span><strong>{row.filename}</strong><small>{Math.ceil(row.size/1024)} KB · {row.created_name} · {new Date(row.created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</small></span></a><button type="button" aria-label={'Remover '+row.filename} title="Remover anexo" disabled={busy} onClick={()=>void remove(row)}><Trash2 size={17}/></button></article>)}</div>}
 </section>;
}
