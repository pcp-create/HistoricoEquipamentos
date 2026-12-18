import {orderReviewSignature} from "../lib/service-scheduling/order-review";
import {notifyOperationTeamChange} from "../lib/service-scheduling/team-notifications";
import {PDFDocument} from "pdf-lib";
import {prepareCustomerEmail} from "../lib/service-scheduling/customer-email";
import {recallOperation} from "../lib/service-scheduling/recall-operation";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import {mutateSchedule} from "../lib/service-scheduling/store";
import {claimNotifications} from "../lib/tasks/notifications";
import { handoffOperation } from "../lib/service-scheduling/workflow";
import { releaseSchedule } from "../lib/service-scheduling/release";
import { prepareCustomerDelivery } from "../lib/service-scheduling/customer-delivery";
import {
  claimServiceMessages,
  acknowledgeServiceMessage,
} from "../lib/service-scheduling/notifications";
import { createTask, updateTask } from "../lib/tasks/store";
import {
  billingMaterialOwner,
  createBillingMaterialTask,
} from "../lib/warehouse/billing-material-task";
import {
  photoLimit,
  validateAlertComments,
} from "../lib/service-scheduling/checklists";
test("NOK requires a photo without requiring a comment", () => {
  const field = {
      id: "filter",
      label: "Filtro",
      type: "flag2",
      required: true,
      maxPhotos: 0,
      alertOptions: [],
    },
    stage = { id: "s", name: "Inspeção", fields: [field] };
  assert.ok(photoLimit(field) > 0);
  assert.throws(
    () => validateAlertComments(stage, { filter: "NOK" }, {}),
    /foto/,
  );
  assert.throws(
    () =>
      validateAlertComments(
        stage,
        { filter: "NOK" },
        { filter: { comment: "Substituir ref. 123" } },
      ),
    /foto/,
  );
  assert.doesNotThrow(() =>
    validateAlertComments(
      stage,
      { filter: "NOK" },
      { filter: { comment: "Substituir ref. 123", photos: ["1"] } },
    ),
  );
  assert.doesNotThrow(() => validateAlertComments(stage, { filter: "OK" }, {}));
});
test("execution handoffs preserve one task; releases, customer sends and approval corrections validate and deduplicate", async () => {
  const db = new PGlite(),
    g = globalThis as any,
    old = g.historyPool,
    query = db.query.bind(db);
  g.historyPool = { query, connect: async () => ({ query, release() {} }) };
  try {
    await db.exec("CREATE ROLE anon;CREATE ROLE authenticated;");
    for (const name of [
      "008_administration",
      "009_employees",
      "010_tasks",
      "011_task_kanban",
      "012_manual_tasks",
      "016_task_order_links",
      "018_task_assignment_reason",
      "022_task_activity_progress",
      "024_task_stages",
      "027_task_stage_assignment",
      "028_service_scheduling",
      "029_order_links",
      "030_service_schedule_visibility",
      "037_field_operations",
      "038_time_adjustment_requests",
      "017_task_reminders",
      "041_task_completion_notifications",
      "042_restricted_tasks",
      "044_task_followers",
      "073_task_approvals",
      "093_service_execution_workflow",
    ])
      await db.exec(readFileSync("sql/" + name + ".sql", "utf8"));
    await db.exec(`CREATE TABLE web_task_process_stages(id bigint,task_id bigint,entered_at timestamptz,historical_start_unknown boolean);
 CREATE TABLE crm_task_opportunities(task_id bigint,opportunity_id uuid);
 CREATE TABLE crm_proposals(id uuid,opportunity_id uuid);
 CREATE TABLE crm_order_links(proposal_id uuid,company_id int,order_id bigint);
 CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,numero_sequencia bigint,cliente_nome text,equipamento text,situacao_nome text);
 INSERT INTO m8_ordens_servico VALUES(1,100,15128,'Cliente','Compressor','COBRANÇA A.T.');
 CREATE TABLE m8_order_equipment_links(company_id int,order_id bigint,equipment_id bigint,stale boolean);
 CREATE TABLE m8_equipment_catalog(equipment_id bigint,name text,present boolean);
 CREATE TABLE web_service_checklist_photos(id bigint,operation_id uuid,content bytea);
 INSERT INTO web_user_access(email,display_name,phone,role,job_title,updated_by) VALUES('planner@test.com','Planejador','5547999999999','user','Planejador','test'),('tech@test.com','Técnico','5547999999998','user','Técnico','test'),('budget@test.com','Orçamentista','5547999999997','user','Orçamentista','test');
 INSERT INTO web_service_schedules(company_id,order_id,created_by) VALUES(1,100,'planner@test.com');`);
    await db.exec("CREATE FUNCTION reconcile_commercial_processes() RETURNS integer LANGUAGE sql AS 'SELECT 0';CREATE TABLE crm_stage_limit_settings(id int,limits jsonb);CREATE TABLE web_service_flow_periods(company_id int,order_id bigint,entered_at timestamptz,exited_at timestamptz,historical_start_unknown boolean);CREATE TABLE web_service_flow_deadlines(flow_status_id bigint,limit_minutes int,clock text);CREATE TABLE crm_closings(company_id int,order_id bigint,task_id bigint,proposal_id uuid,state text);ALTER TABLE m8_ordens_servico ADD COLUMN status text DEFAULT 'Pendente',ADD COLUMN status_lancamento_nome text,ADD COLUMN status_lancamento_id bigint;");
    await db.exec(readFileSync('sql/160_order_task_hierarchy.sql','utf8'));
    const schedule = (await query<any>("SELECT * FROM web_service_schedules"))
        .rows[0],
      id = randomUUID();
    const run = {
      template: {
        id: "c",
        name: "Inspeção",
        items: [],
        stages: [
          {
            id: "s",
            name: "Inspeção",
            fields: [
              { id: "t", label: "Relato", type: "text", internalNote: true },
            ],
          },
        ],
      },
      stages: {
        s: {
          status: "submitted",
          answers: { t: "Serviço realizado" },
          details: { t: { internalNote: "Custo interno" } },
        },
      },
      submission: { at: new Date().toISOString(), by: "tech@test.com" },
    };
    await query(
      "INSERT INTO web_service_operations(id,schedule_id,position,document,status,updated_by,sent_at) VALUES($1,1,1,$2,'awaiting_execution','planner@test.com',now())",
      [
        id,
        JSON.stringify({
          responsible: "tech@test.com",
          description: "Manutenção preventiva",
          checklistId: "c",
          checklistRun: run,
        }),
      ],
    );
    const op = () =>
      query<any>("SELECT * FROM web_service_operations WHERE id=$1", [id]).then(
        (r) => r.rows[0],
      );
    const taskId = await handoffOperation(
      db,
      await op(),
      schedule,
      "planner@test.com",
      "execution",
    );
    assert.equal(
      (
        await query<any>("SELECT assigned_to FROM web_tasks WHERE id=$1", [
          taskId,
        ])
      ).rows[0].assigned_to,
      "tech@test.com",
    );
    const operationTaskVersion=(await query<any>('SELECT version FROM web_tasks WHERE id=$1',[taskId])).rows[0].version;
    const parentTask=(await query<any>('SELECT p.* FROM web_tasks t JOIN web_tasks p ON p.id=t.parent_task_id WHERE t.id=$1',[taskId])).rows[0];
    await assert.rejects(updateTask({id:String(parentTask.id),version:parentTask.version,action:'move',column:'completed'},{email:'planner@test.com'} as any),/tarefa principal/);
    await assert.rejects(updateTask({id:taskId,version:operationTaskVersion,action:'move',column:'completed'},{email:'tech@test.com'} as any),/automaticamente/);
    await assert.rejects(updateTask({id:taskId,version:operationTaskVersion,action:'reopen'},{email:'tech@test.com'} as any),/automaticamente/);
    // Recalling a sent operation preserves data, moves its task to planning and hides it from the portal.
    await assert.rejects(async()=>recallOperation(db,await op(),'planner@test.com',{confirmReturn:true,reason:'Ajuste'}),/revisão/);
    await db.exec('BEGIN');
    const recallBefore=await op();
    const draftRun=structuredClone(recallBefore.document.checklistRun);delete draftRun.submission;
    draftRun.stages.s.status='released';
    recallBefore.document={...recallBefore.document,checklistRun:draftRun};
    await query('UPDATE web_service_operations SET document=$2 WHERE id=$1',[id,JSON.stringify(recallBefore.document)]);
    await assert.rejects(()=>recallOperation(db,recallBefore,'planner@test.com',{reason:'Ajuste'}),/Confirme/);
    await assert.rejects(()=>recallOperation(db,recallBefore,'planner@test.com',{confirmReturn:true,reason:' '}),/motivo/);
    const activeSession=randomUUID();
    await query("INSERT INTO web_field_sessions(id,operation_id,actor,kind,state,started_at,segment_at,active_seconds) VALUES($1,$2,'tech@test.com','work','running',now()-interval '1 hour',now()-interval '30 minutes',1800)",[activeSession,id]);
    const pausedSession=randomUUID();
    await query("INSERT INTO web_field_sessions(id,operation_id,actor,kind,state,started_at,segment_at,active_seconds,pause_seconds) VALUES($1,$2,'budget@test.com','work','paused',now()-interval '1 hour',now()-interval '10 minutes',2400,600)",[pausedSession,id]);
    await query('CREATE TABLE web_field_session_links(source_session_id uuid,target_session_id uuid,mode text)');
    await query("INSERT INTO web_field_session_links VALUES($1,$2,'live')",[activeSession,pausedSession]);
    const recalled=await recallOperation(db,recallBefore,'planner@test.com',{confirmReturn:true,reason:'Ajustar programação'});
    const closed=(await query<any>('SELECT id,state,active_seconds,pause_seconds,finished_at FROM web_field_sessions WHERE id=ANY($1::uuid[]) ORDER BY id',[[activeSession,pausedSession]])).rows;
    assert.equal(closed.length,2);assert.ok(closed.every((row:any)=>row.state==='finished'&&row.finished_at));
    assert.ok(Number(closed.find((row:any)=>row.id===activeSession).active_seconds)>=3600);
    assert.ok(Number(closed.find((row:any)=>row.id===pausedSession).pause_seconds)>=1200);
    assert.equal((await query<any>("SELECT count(*)::int n FROM web_service_operation_events WHERE operation_id=$1 AND action='work_log' AND description LIKE 'Apontamento encerrado pelo planejamento%'",[id])).rows[0].n,2);
    assert.equal((await query<any>('SELECT mode FROM web_field_session_links WHERE target_session_id=$1',[pausedSession])).rows[0].mode,'copy');
    assert.equal(recalled.document.equipmentLocked,false);
    assert.equal(recalled.sent_at,null);assert.equal(recalled.version,recallBefore.version+1);
    assert.deepEqual(recalled.document.checklistRun,draftRun);
    assert.equal(recalled.document.checklistReturn.reason,'Ajustar programação');
    assert.equal((await query<any>('SELECT assigned_to FROM web_tasks WHERE id=$1',[taskId])).rows[0].assigned_to,'planner@test.com');
    assert.equal((await query('SELECT * FROM web_service_operations WHERE id=$1 AND sent_at IS NOT NULL',[id])).rows.length,0);
    await assert.rejects(()=>recallOperation(db,recalled,'planner@test.com',{confirmReturn:true,reason:'Repetido'}),/ainda não foi enviada/);
    await db.exec('ROLLBACK');
    // Reassignment after dispatch requires confirmation and preserves synchronized answers.
    await query("UPDATE web_service_schedule_settings SET document=jsonb_set(document,'{checklists}',$1::jsonb)",[JSON.stringify([run.template])]);
    const beforeReassignment=await op();
    const change={action:'operation',scheduleId:String(schedule.id),operationId:id,version:beforeReassignment.version,document:{...beforeReassignment.document,responsible:'budget@test.com'}};
    await assert.rejects(()=>mutateSchedule(change,'planner@test.com'),/Confirme/);
    const reassigned=(await mutateSchedule({...change,confirmResponsibleChange:true},'planner@test.com')).operation;
    assert.equal(reassigned.document.responsible,'budget@test.com');
    assert.deepEqual(reassigned.document.checklistRun,beforeReassignment.document.checklistRun);
    assert.equal((await query<any>('SELECT assigned_to FROM web_tasks WHERE id=$1',[taskId])).rows[0].assigned_to,'budget@test.com');
    await mutateSchedule({...change,version:reassigned.version,document:{...reassigned.document,responsible:'tech@test.com'},confirmResponsibleChange:true},'planner@test.com');
    let teamNotices=(await query<any>("SELECT * FROM web_service_notifications WHERE source_key LIKE 'operation-team:%'")).rows;
    assert.equal(teamNotices.length,4,'each replacement notifies the old and new technician');
    assert.ok(teamNotices.some(n=>n.recipient==='tech@test.com'&&n.text.includes('retirado')));
    const newTechnician=(await query<any>("SELECT display_name FROM web_user_access WHERE email='budget@test.com'")).rows[0].display_name;
    assert.ok(teamNotices.some(n=>n.recipient==='tech@test.com'&&n.text.includes('serviço enviado ao técnico '+newTechnician)));
    assert.ok(teamNotices.some(n=>n.recipient==='budget@test.com'&&n.text.includes('incluído como responsável')));
    let teamOperation=await op();
    const saveTeam=async(support:string[])=>{
      teamOperation=(await mutateSchedule({action:'operation',scheduleId:String(schedule.id),operationId:id,version:teamOperation.version,document:{...teamOperation.document,support}},'planner@test.com')).operation;
    };
    await saveTeam(['budget@test.com']);
    await saveTeam(['budget@test.com']);
    await saveTeam([]);
    teamNotices=(await query<any>("SELECT * FROM web_service_notifications WHERE source_key LIKE 'operation-team:%'")).rows;
    assert.equal(teamNotices.length,6,'unchanged team does not notify; support entry and removal each notify');
    assert.ok(teamNotices.some(n=>n.recipient==='budget@test.com'&&n.text.includes('incluído como apoio')));
    assert.ok(teamNotices.some(n=>n.recipient==='budget@test.com'&&n.text.includes('atuava como apoio')));
    assert.ok(teamNotices.every(n=>n.text.includes('OS 15128')&&n.text.includes('OP01')&&n.text.includes('Cliente')));
    // Six operations for the same technician produce a single OS WhatsApp notice.
    await db.exec('BEGIN');
    for(let position=2;position<=6;position++){
      const extra=(await query<any>("INSERT INTO web_service_operations(id,schedule_id,position,document,status,updated_by,sent_at) VALUES($1,1,$2,$3,'awaiting_execution','planner@test.com',now()) RETURNING *",[randomUUID(),position,JSON.stringify({responsible:'tech@test.com',description:'Operação adicional'})])).rows[0];
      await handoffOperation(db,extra,schedule,'planner@test.com','execution');
    }
    assert.equal((await query("SELECT * FROM web_tasks WHERE parent_task_id IS NOT NULL")).rows.length,6);
    assert.equal((await query("SELECT * FROM web_service_notifications WHERE source_key LIKE 'schedule-dispatch:%'")).rows.length,1);
    assert.equal((await query("SELECT * FROM web_task_notifications")).rows.length,0,'no per-operation or follower WhatsApp');
    // Another technician on the same OS receives their own single notice.
    const different={...await op(),id:randomUUID(),position:7,document:{responsible:'budget@test.com'}};
    await query("INSERT INTO web_service_operations(id,schedule_id,position,document,status,updated_by,sent_at) VALUES($1,1,7,$2,'awaiting_execution','planner@test.com',now())",[different.id,JSON.stringify(different.document)]);
    await handoffOperation(db,different,schedule,'planner@test.com','execution');
    assert.equal((await query("SELECT * FROM web_service_notifications WHERE source_key LIKE 'schedule-dispatch:%'")).rows.length,2);
    await db.exec('ROLLBACK');
    const claimed=await claimServiceMessages();
    assert.equal(claimed.filter(n=>n.text.includes('Operação retirada')).length,3,'removal notices reach technicians no longer assigned');
    const osNotices=claimed.filter(n=>!n.text.includes('OP01'));
    assert.equal(osNotices.length,1);assert.equal(osNotices[0].number,'5547999999998');
    assert.match(osNotices[0].text,/OS 15128/);assert.doesNotMatch(osNotices[0].text,/TAR-|Operação 1/);
    for(const notice of claimed)await acknowledgeServiceMessage(notice.id.slice(8),notice.token);
    await handoffOperation(db,await op(),schedule,'planner@test.com','execution');
    assert.equal((await claimServiceMessages()).length,0,'resending other operations must not repeat the OS notice');
    await query(
      "UPDATE web_service_operations SET status='awaiting_review' WHERE id=$1",
      [id],
    );
    const executorBefore=await op();
    const executorEdit={action:'checklist_review_save',scheduleId:String(schedule.id),operationId:id,version:executorBefore.version,stages:[],executorName:'Executante corrigido'};
    await assert.rejects(()=>mutateSchedule(executorEdit,'unauthorized@test.com'));
    await assert.rejects(()=>mutateSchedule({...executorEdit,executorName:''},'planner@test.com'),/nome/);
    const executorAfter=(await mutateSchedule(executorEdit,'planner@test.com')).operation;
    assert.equal(executorAfter.document.checklistRun.reportExecutorName,'Executante corrigido');
    assert.equal(executorAfter.document.responsible,executorBefore.document.responsible);
    assert.ok((await query("SELECT 1 FROM web_service_operation_events WHERE operation_id=$1 AND action='review_executor'",[id])).rows.length);
    await assert.rejects(()=>mutateSchedule(executorEdit,'planner@test.com'),/alterada/);
    assert.equal(
      await handoffOperation(
        db,
        await op(),
        schedule,
        "tech@test.com",
        "review",
      ),
      taskId,
    );
    assert.equal(
      (
        await query<any>("SELECT assigned_to FROM web_tasks WHERE id=$1", [
          taskId,
        ])
      ).rows[0].assigned_to,
      "planner@test.com",
    );
    assert.equal((await query("SELECT * FROM web_task_notifications")).rows.length,0);
    await query("INSERT INTO web_task_notifications(task_id,task_version,recipient) SELECT id,version,assigned_to FROM web_tasks WHERE id=$1",[taskId]);
    assert.deepEqual(await claimNotifications('https://rjcompressores.app'),[],'legacy operation and planner/follower copies are not delivered');
    assert.equal((await query("SELECT * FROM web_tasks WHERE parent_task_id IS NOT NULL")).rows.length, 1);
    await assert.rejects(
      releaseSchedule(
        db,
        "1",
        "planner@test.com",
        "billing",
        "budget@test.com",
      ),
      /Revise todas/,
    );
    const request = {
      scheduleId: "1",
      phone: "5547999999999",
      requestId: randomUUID(),
    };
    const emailInput={scheduleId:'1',operationIds:[id],to:'cliente@example.com',subject:'Relatório OS 12345',body:'Segue o relatório resumido.'};
    await assert.rejects(prepareCustomerEmail(emailInput,'planner@test.com'),/operações revisadas/);
    await assert.rejects(
      prepareCustomerDelivery(db, request, "planner@test.com"),
      /Conclua a revisão/,
    );
    await query(
      "UPDATE web_service_operations SET status='reviewed' WHERE id=$1",
      [id],
    );
    await handoffOperation(
      db,
      await op(),
      schedule,
      "planner@test.com",
      "reviewed",
    );
    assert.equal((await query<any>('SELECT status FROM web_tasks WHERE id=$1',[taskId])).rows[0].status,'completed');
    await releaseSchedule(
      db,
      "1",
      "planner@test.com",
      "billing",
      "budget@test.com",
    );
    await releaseSchedule(
      db,
      "1",
      "planner@test.com",
      "billing",
      "budget@test.com",
    );
    assert.equal((await query("SELECT * FROM web_tasks WHERE parent_task_id IS NOT NULL")).rows.length, 1);
    assert.equal(
      (
        await query<any>("SELECT assigned_to FROM web_tasks WHERE id=$1", [
          taskId,
        ])
      ).rows[0].assigned_to,
      "budget@test.com",
    );
    assert.equal(
      (await query<any>("SELECT release_kind FROM web_service_schedules"))
        .rows[0].release_kind,
      "billing",
    );
    const reviewedOperations=(await query<any>('SELECT * FROM web_service_operations WHERE schedule_id=$1',[schedule.id])).rows;
    await query("INSERT INTO web_access_events(event,email,actor,details) VALUES('service_order_reviewed','planner@test.com','planner@test.com',$1)",[JSON.stringify({scheduleId:String(schedule.id),signature:orderReviewSignature(reviewedOperations)})]);
    const email=await prepareCustomerEmail(emailInput,'planner@test.com');
    const mime=Buffer.from(email.raw,'base64url').toString();
    assert.match(mime,/Content-Type: application\/pdf/);assert.ok(email.reportFilename.startsWith('OS '));
    const attachment=mime.split('Content-Transfer-Encoding: base64\r\n\r\n')[2].split('\r\n--')[0];
    const emailPdf=await PDFDocument.load(Buffer.from(attachment.replace(/\s/g,''),'base64'));
    assert.ok(emailPdf.getPageCount()>0);
    assert.equal((await query('SELECT * FROM web_service_customer_reports')).rows.length,0,'preparing an email does not queue WhatsApp delivery');
    await prepareCustomerDelivery(db, request, "planner@test.com");
    await prepareCustomerDelivery(db, request, "planner@test.com");
    const reports = (
      await query<any>("SELECT * FROM web_service_customer_reports")
    ).rows;
    assert.equal(reports.length, 1);
    assert.equal(reports[0].filename,'OS 15128 - Cliente - Compressor.pdf');
    assert.ok(reports[0].content.length > 0);
    const messages = await claimServiceMessages();
    assert.equal(messages.length, 1);
    assert.match(messages[0].text, /customer-report\/[a-f0-9]{64}/);
    assert.equal(messages[0].number, request.phone);
    const { GET: customerPdf } =
      await import("../app/api/service-scheduling/customer-report/[token]/route");
    const token = messages[0].text.match(/customer-report\/([a-f0-9]{64})/)![1];
    const requestPdf = new Request(
      "https://rjcompressores.app/api/service-scheduling/customer-report/" +
        token,
    );
    const available = await customerPdf(requestPdf, {
      params: Promise.resolve({ token }),
    });
    assert.equal(available.status, 200);
    assert.equal(available.headers.get("Content-Type"), "application/pdf");
    assert.equal(
      (
        await customerPdf(requestPdf, {
          params: Promise.resolve({ token: "0".repeat(64) }),
        })
      ).status,
      404,
    );
    await query(
      "UPDATE web_service_customer_reports SET expires_at=now()-interval '1 day'",
    );
    assert.equal(
      (await customerPdf(requestPdf, { params: Promise.resolve({ token }) }))
        .status,
      404,
    );

    assert.equal((await claimServiceMessages()).length, 0);
    await acknowledgeServiceMessage(messages[0].id.slice(8), messages[0].token);
    await acknowledgeServiceMessage(messages[0].id.slice(8), messages[0].token);
    const creator = { id: "planner", email: "planner@test.com" },
      approver = { id: "tech", email: "tech@test.com" };
    const approval = await createTask(
      {
        title: "Aprovar peça",
        description: "Comprar filtro",
        taskType: "approval",
        assignedTo: approver.email,
        priority: "normal",
        dueDate: "",
        orderCompany: "1",
        orderId: "100",
      },
      creator,
    );
    const rejected = await updateTask(
      {
        action: "approval_decide",
        id: String(approval.task.id),
        version: 1,
        decision: "rejected",
        reason: "Corrigir a referência do filtro.",
      },
      approver,
    );
    await assert.rejects(
      updateTask(
        {
          action: "approval_retry",
          id: String(approval.task.id),
          version: rejected.task.version,
          description: "Ref. corrigida 123",
        },
        approver,
      ),
    );
    const corrected = await updateTask(
      {
        action: "approval_retry",
        id: String(approval.task.id),
        version: rejected.task.version,
        description: "Ref. corrigida 123",
      },
      creator,
    );
    assert.equal(corrected.task.approval_state, "rejected");
    assert.equal(
      corrected.task.approval_reason,
      "Corrigir a referência do filtro.",
    );
    assert.ok(corrected.approvalCorrection);
    const child = (
      await query<any>("SELECT * FROM web_tasks WHERE approval_parent_id=$1", [
        approval.task.id,
      ])
    ).rows[0];
    assert.equal(child.approval_state, "pending");
    assert.match(child.approval_description, /Ref. corrigida 123/);
    await updateTask(
      {
        action: "approval_retry",
        id: String(approval.task.id),
        version: corrected.task.version,
        description: "Ref. corrigida 123",
      },
      creator,
    );
    assert.equal(
      (
        await query("SELECT * FROM web_tasks WHERE approval_parent_id=$1", [
          approval.task.id,
        ])
      ).rows.length,
      1,
    );
    assert.equal(await billingMaterialOwner(db, "1", "100"), "budget@test.com");
    const addition = randomUUID(),
      info = {
        orderNumber: "15128",
        productCode: "123",
        productName: "Filtro",
        quantity: 1,
        unit: "UN",
        price: 100,
        justification: "Falha identificada",
      };
    const budget = await createBillingMaterialTask(
      db,
      addition,
      { company: "1", order: "100" },
      creator.email,
      info,
      "budget@test.com",
    );
    assert.equal(
      await createBillingMaterialTask(
        db,
        addition,
        { company: "1", order: "100" },
        creator.email,
        info,
        "budget@test.com",
      ),
      budget,
    );
    const legacyId = randomUUID();
    await query(
      "INSERT INTO web_service_operations(id,schedule_id,position,document,status,updated_by) VALUES($1,1,2,$2,'awaiting_review','tech@test.com')",
      [
        legacyId,
        JSON.stringify({
          responsible: "tech@test.com",
          description: "Operação anterior",
        }),
      ],
    );
    await query(
      "INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,'dispatch','planner@test.com','Enviada pelo planejador')",
      [legacyId],
    );
    const legacy = (
      await query<any>("SELECT * FROM web_service_operations WHERE id=$1", [
        legacyId,
      ])
    ).rows[0];
    const legacyTask = await handoffOperation(
      db,
      legacy,
      { ...schedule, created_by: "Sistema · Entrada automática" },
      "tech@test.com",
      "review",
    );
    assert.equal(
      (
        await query<any>("SELECT assigned_to FROM web_tasks WHERE id=$1", [
          legacyTask,
        ])
      ).rows[0].assigned_to,
      "planner@test.com",
    );
  } finally {
    g.historyPool = old;
    await db.close();
  }
});

 test('editing an undispatched operation never queues team notifications',async()=>{
  const c={query:async()=>{throw Error('Must not query or queue for an undispatched operation');}};
  await notifyOperationTeamChange(c,{document:{responsible:'old@example.com'}},{sent_at:null,document:{responsible:'new@example.com',support:['support@example.com']}},{});
 });
