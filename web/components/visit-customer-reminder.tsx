'use client';
import {defaultCustomerReminder,type CustomerReminder} from '@/lib/visits/customer-reminder-model';
export default function VisitCustomerReminder({value,onChange,phone}:{value?:CustomerReminder|null;onChange:(value:CustomerReminder)=>void;phone:string}){
 const current=value||{enabled:false,days:1,message:defaultCustomerReminder};
 return <section style={{border:'1px solid #d7e4ef',borderRadius:12,padding:16,display:'grid',gap:12}}>
 <label style={{display:'flex',flexDirection:'row',justifyContent:'flex-start',alignItems:'center',gap:10,cursor:'pointer',margin:0}}><input type="checkbox" role="switch" checked={current.enabled} onChange={e=>onChange({...current,enabled:e.target.checked})} style={{appearance:'none',width:42,minWidth:42,height:24,minHeight:24,padding:0,border:0,boxSizing:'border-box',borderRadius:20,backgroundColor:current.enabled?'#246399':'#b8c6d3',backgroundImage:'radial-gradient(circle, white 8px, transparent 9px)',backgroundSize:'24px 24px',backgroundRepeat:'no-repeat',backgroundPosition:current.enabled?'right center':'left center',position:'relative',flexShrink:0,margin:0}}/><strong>Enviar lembrete ao cliente?</strong></label>
 {current.enabled&&<><label>Quantos dias antes da visita?<input type="number" required min={1} max={365} step={1} value={Number.isNaN(current.days)?'':current.days} onChange={e=>onChange({...current,days:e.target.valueAsNumber})}/></label><small>Envio no mesmo horário da visita (Brasília), com a antecedência em dias corridos, para o contato da visita: {phone||'informe o telefone do contato'}.</small>
 <label>Mensagem ao cliente<textarea required rows={7} maxLength={4000} value={current.message} onChange={e=>onChange({...current,message:e.target.value})}/></label>
 <small>Os campos entre chaves são preenchidos no envio: {'{nome_cliente}'}, {'{pessoa_contato}'}, {'{nome_visitante}'}, {'{criador_visita}'}, {'{telefone_criador_visita}'}, {'{data_visita}'}, {'{hora_visita}'}, {'{agendamento}'}, {'{quando}'} e {'{despedida}'}. “Quando” será hoje, amanhã ou em X dias, conforme a data do envio. “Agendamento” evita repetir o nome quando o criador e o visitante são a mesma pessoa.</small>
 <button type="button" onClick={()=>onChange({...current,message:defaultCustomerReminder})}>Restaurar texto padrão</button></>}
 </section>;
}
