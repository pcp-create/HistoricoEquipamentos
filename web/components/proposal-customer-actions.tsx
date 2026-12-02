'use client';
import {useState} from 'react';
export default function ProposalCustomerActions({token,accepted}:{token:string;accepted:boolean}){
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[done,setDone]=useState(accepted);
 async function respond(action:'accept'|'seller'){
  setBusy(true);setMessage('');try{const r=await fetch(`/proposta/${token}/resposta`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,confirmed})});const data=await r.json();if(!r.ok)throw Error(data.error||'Não foi possível registrar sua resposta.');setDone(data.state==='accepted');setMessage(data.state==='accepted'?'Aceite registrado. O vendedor foi avisado e dará andamento ao pedido.':'O vendedor foi avisado para entrar em contato com você.');}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
 }
 return <section>{done?<p>Proposta aceita. O vendedor dará andamento ao pedido.</p>:<><label style={{display:'flex',gap:12,margin:'24px 0'}}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Li a proposta e concordo com os valores e condições desta revisão.</label><div style={{display:'flex',gap:16,flexWrap:'wrap'}}><button disabled={busy||!confirmed} onClick={()=>void respond('accept')}>1 - Confirmar aceite</button><button disabled={busy} onClick={()=>void respond('seller')}>2 - Conversar com o Vendedor</button></div></>}{message&&<p role="status">{message}</p>}</section>;
}
