import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {saveCustomerReminder} from '../lib/visits/customer-reminder';
import {claimVisitAlerts} from '../lib/visits/alerts';
import {defaultCustomerReminder,reminderDate,renderCustomerReminder,reminderPhone} from '../lib/visits/customer-reminder-model';
test('dates and wording use calendar days in Brasília',()=>{
 assert.equal(reminderDate('2026-12-10T14:00:00Z',2).toISOString(),'2026-12-08T14:00:00.000Z');
 assert.equal(reminderPhone('(47) 99999-1234'),'5547999991234');assert.equal(reminderPhone('123'),null);
 const values={customer:'Cliente ABC',visitor:'João',creator:'Maria',creatorPhone:'(47) 99999-1234',contact:'Ana',visit:'2026-12-10T14:00:00Z'};
 const text=renderCustomerReminder(defaultCustomerReminder,values,new Date('2026-12-09T09:00:00Z'));
 assert.equal(renderCustomerReminder('Olá, {pessoa_contato}! Agendado com {pessoa de contato}.',values),'Olá, Ana! Agendado com Ana.');
 assert.match(text,/amanhã/);assert.match(text,/Maria/);assert.ok(text.includes('*(47) 99999-1234*'));assert.ok(text.includes('*amanhã*'));assert.match(text,/11:00/);assert.doesNotMatch(text,/\{/);
 assert.match(renderCustomerReminder(defaultCustomerReminder,values,new Date('2026-12-08T09:00:00Z')),/em 2 dias/);
 assert.match(renderCustomerReminder(defaultCustomerReminder,values,new Date('2026-12-10T09:00:00Z')),/hoje/);
});
test('queue reschedules, disables, skips cancelled visits and claims once without seller phone',async()=>{
 const pg=new PGlite(),id='11111111-1111-4111-8111-111111111111';
 const db:any={connect:async()=>({query:pg.query.bind(pg),release(){}})};
 try{
 await pg.exec(`CREATE TABLE web_sales_visits(id uuid PRIMARY KEY,scheduled_at timestamptz,status text,phone text,customer_reminder jsonb,seller text,description text,outcome text,contact text,customer_key text);
 CREATE TABLE web_sales_visit_alerts(id uuid PRIMARY KEY,visit_id uuid,recipient text,scheduled_at timestamptz,customer_message text,state text DEFAULT 'pending',attempts integer DEFAULT 0,lease_token uuid,sent_at timestamptz,UNIQUE(visit_id,recipient,scheduled_at));
 CREATE TABLE web_user_access(email text,phone text,enabled boolean,display_name text);
 CREATE TABLE web_sales_leads(id uuid,name text);CREATE TABLE m8_customer_directory(person_id bigint,name text);
 INSERT INTO web_user_access VALUES('seller',NULL,true,'João'),('creator','47988881234',true,'Maria');INSERT INTO m8_customer_directory VALUES(1,'Cliente ABC');`);
 await pg.query("INSERT INTO web_sales_visits VALUES($1,now()+interval '10 days','scheduled','47999991234',NULL,'seller','','','Ana','m8:1')",[id]);
 await saveCustomerReminder(pg,id,undefined,'creator');assert.equal((await pg.query('SELECT * FROM web_sales_visit_alerts')).rows.length,0);
 const config={enabled:true,days:2,message:defaultCustomerReminder};
 await pg.query("UPDATE web_sales_visits SET phone='123' WHERE id=$1",[id]);
 await assert.rejects(saveCustomerReminder(pg,id,config,'creator'),/WhatsApp válido/);
 await pg.query("UPDATE web_sales_visits SET phone='47999991234' WHERE id=$1",[id]);
 await saveCustomerReminder(pg,id,config,'creator');await saveCustomerReminder(pg,id,config,'creator');assert.equal((await pg.query('SELECT * FROM web_sales_visit_alerts')).rows.length,1);
 await assert.rejects(saveCustomerReminder(pg,id,{...config,days:11},'creator'),/já passou/);
 await assert.rejects(saveCustomerReminder(pg,id,{...config,days:0},'creator'),/antecedência/);
 await assert.rejects(saveCustomerReminder(pg,id,{...config,message:''},'creator'),/mensagem/);
 await pg.query("UPDATE web_sales_visits SET scheduled_at=scheduled_at+interval '1 day' WHERE id=$1",[id]);
 await saveCustomerReminder(pg,id,undefined,'creator');assert.equal((await pg.query("SELECT * FROM web_sales_visit_alerts WHERE state='pending'")).rows.length,1);
 await saveCustomerReminder(pg,id,{enabled:false},'creator');assert.equal((await pg.query("SELECT * FROM web_sales_visit_alerts WHERE state='pending'")).rows.length,0);
 await saveCustomerReminder(pg,id,config,'creator');
 await pg.exec("UPDATE web_sales_visit_alerts SET scheduled_at=now()-interval '1 hour' WHERE state='pending'");
 const messages=await claimVisitAlerts('https://example.test',20,db);assert.equal(messages.length,1);assert.equal(messages[0].number,'5547999991234');assert.match(messages[0].text,/João/);assert.match(messages[0].text,/Maria/);assert.match(messages[0].text,/Ana/);assert.match(messages[0].text,/47988881234/);
 assert.equal((await claimVisitAlerts('https://example.test',20,db)).length,0);
 await pg.exec("UPDATE web_sales_visit_alerts SET attempts=0;UPDATE web_sales_visits SET status='cancelled'");
 assert.equal((await claimVisitAlerts('https://example.test',20,db)).length,0);
 }finally{await pg.close()}
});

test('scheduling wording compares user identities, preserves different people and supports saved defaults',()=>{
 const values={customer:'Empresa',visitor:'João',creator:'João',creatorId:' joao@example.com ',visitorId:'JOAO@example.com',creatorPhone:'47999991234',visit:'2026-12-10T14:00:00Z'};
 const same=renderCustomerReminder(defaultCustomerReminder,values);
 assert.match(same,/conforme combinado/);assert.doesNotMatch(same,/conforme agendado com/);assert.match(same,/47999991234/);
 const different=renderCustomerReminder(defaultCustomerReminder,{...values,creatorId:'other@example.com'});
 assert.ok(different.includes('conforme agendado com *João*'));
 assert.equal(renderCustomerReminder('Visita conforme agendado com *{criador_visita}*.',values),'Visita conforme combinado.');
 assert.equal(renderCustomerReminder('Contato: *{criador_visita}*.',values),'Contato: *João*.');
 assert.ok(renderCustomerReminder(defaultCustomerReminder,{...values,creatorId:undefined}).includes('conforme agendado com *João*'));
});
