'use client';
import {useState} from 'react';
import CrmEmailSettings from './crm-email-settings';
import {crmApi} from './crm-api';
import ActionNotice from './action-notice';
export default function CrmClosingEmailConfig(){
 const [config,setConfig]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 return <section className="results-panel"><h2>Envio de fechamentos</h2><p>Configure o assunto, a mensagem e a conexão do Gmail para os e-mails de fechamento.</p><button type="button" className="button primary" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{setConfig(await crmApi('?proposalEmailSettings=1&mode=closing'));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>Configurar e-mails de fechamento</button>{error&&<ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>}{config&&<CrmEmailSettings closing initial={config} onClose={()=>setConfig(null)} onSaved={setConfig}/>}</section>;
}
