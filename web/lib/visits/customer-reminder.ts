import 'server-only';
import {randomUUID} from 'node:crypto';
import {AdminInputError} from '../admin-store';
import {reminderDate,reminderPhone} from './customer-reminder-model';
export async function saveCustomerReminder(c:any,id:string,raw:any,actor:string){
 const v=(await c.query('SELECT * FROM web_sales_visits WHERE id=$1 FOR UPDATE',[id])).rows[0];
 const setting=raw===undefined?v.customer_reminder:raw;
 if(setting==null&&raw===undefined)return;
 if(!setting||typeof setting!=="object"||Array.isArray(setting))throw new AdminInputError("Configuração do lembrete inválida.");
 if(typeof setting.enabled!=='boolean')throw new AdminInputError('Informe se deseja enviar lembrete ao cliente.');
 if(setting.enabled){
  if(!Number.isInteger(setting.days)||setting.days<1||setting.days>365)throw new AdminInputError('Informe de 1 a 365 dias de antecedência.');
  if(typeof setting.message!=='string'||!setting.message.trim()||setting.message.length>4000)throw new AdminInputError('Informe uma mensagem de até 4.000 caracteres.');
  if(!reminderPhone(v.phone))throw new AdminInputError('Informe um WhatsApp válido com DDD no contato da visita.');
 }
 const current=v.customer_reminder;
 const config=setting.enabled?{enabled:true,days:setting.days,message:setting.message.trim(),creator:current?.creator||actor}:{enabled:false,creator:current?.creator||actor};
 const at=setting.enabled?reminderDate(v.scheduled_at,setting.days):null;
 const previous=(await c.query("SELECT * FROM web_sales_visit_alerts WHERE visit_id=$1 AND customer_message IS NOT NULL AND state IN ('pending','sent') ORDER BY scheduled_at DESC LIMIT 1",[id])).rows[0];
 const unchanged=previous&&at&&new Date(previous.scheduled_at).getTime()===at.getTime()&&current?.message===config.message;
 if(setting.enabled&&v.status==='scheduled'&&!unchanged&&at!.getTime()<=Date.now())throw new AdminInputError('A data do lembrete já passou. Reduza a antecedência ou altere a data da visita.');
 await c.query('UPDATE web_sales_visits SET customer_reminder=$2 WHERE id=$1',[id,JSON.stringify(config)]);
 if(unchanged)return;
 await c.query("UPDATE web_sales_visit_alerts SET state='cancelled' WHERE visit_id=$1 AND customer_message IS NOT NULL AND state='pending' AND attempts=0",[id]);
 if(setting.enabled&&v.status==='scheduled')await c.query("INSERT INTO web_sales_visit_alerts(id,visit_id,recipient,scheduled_at,customer_message) VALUES($1,$2,$3,$4,$5) ON CONFLICT(visit_id,recipient,scheduled_at) DO UPDATE SET customer_message=EXCLUDED.customer_message,state=CASE WHEN web_sales_visit_alerts.attempts=0 THEN 'pending' ELSE web_sales_visit_alerts.state END",[randomUUID(),id,'customer',at,config.message]);
}
