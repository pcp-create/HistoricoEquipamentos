import {test} from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFileSync} from 'node:fs';import {syncTasks} from '../lib/tasks/store';
test('CRM-linked preventive tasks survive source updates without a duplicate for the same cycle',async()=>{
 const db=new PGlite();try{
 await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
    for (const f of [
      "008_administration.sql",
      "009_employees.sql",
      "010_tasks.sql",
      "018_task_assignment_reason.sql",
      "011_task_kanban.sql",
      "012_manual_tasks.sql",
      "016_task_order_links.sql",
      "015_task_origin_rules.sql",
      "013_task_territories.sql",
      "041_task_completion_notifications.sql",
      "042_restricted_tasks.sql",
      "024_task_stages.sql",
      "027_task_stage_assignment.sql",
      "017_task_reminders.sql",
      "023_task_reminder_recurrence.sql",
      "044_task_followers.sql",
      "073_task_approvals.sql",
    ])
      await db.exec(
        readFileSync(new URL("../sql/" + f, import.meta.url), "utf8"),
      );

 await db.exec(`CREATE TABLE crm_task_opportunities(task_id bigint);
 INSERT INTO web_tasks(source_key,cycle,equipment_id,origin,title,equipment_name,source_status,priority) VALUES('preventive:7:p','cycle',7,'Preventiva','Plano','Compressor','soon','normal');
 INSERT INTO crm_task_opportunities SELECT id FROM web_tasks;`);
 const c={query:db.query.bind(db)} as any;
 const source:any={key:'preventive:7:p',cycle:'cycle',equipment:'7',plan:null,origin:'Preventiva',title:'Plano',name:'Compressor',customer:'Cliente',state:'late',alert:true,resolved:false,priority:'high',due:'2026-10-01'};
 await syncTasks(async()=>[source],{client:c,preventiveOnly:true});
 assert.equal((await db.query<any>('SELECT source_status FROM web_tasks')).rows[0].source_status,'soon');
 await syncTasks(async()=>[],{client:c,preventiveOnly:true});
 assert.equal((await db.query<any>('SELECT status FROM web_tasks')).rows[0].status,'not_started');
 assert.equal((await syncTasks(async()=>[source],{client:c,preventiveOnly:true})).created,0);
 }finally{await db.close()}
});
