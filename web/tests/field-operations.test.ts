import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {fieldReportPdf} from "../lib/service-scheduling/field-report-pdf";
import { fieldAction, fieldData } from "../lib/service-scheduling/field-store";
import {
  locationOf,
  sessionTotals,
  validatePauseReasons,
} from "../lib/service-scheduling/field-model";
test("location, pause limits and running/paused totals reject invalid inputs", () => {
  assert.throws(() => locationOf(null), /localização/);
  assert.throws(() =>
    locationOf({
      latitude: 91,
      longitude: 0,
      accuracy: 1,
      at: new Date().toISOString(),
    }),
  );
  assert.throws(() =>
    locationOf({ latitude: 0, longitude: 0, accuracy: 1, at: "2020-01-01" }),
  );
  assert.throws(() =>
    validatePauseReasons([{ id: "a", name: "Pausa", minutes: 0 }]),
  );
  assert.deepEqual(
    validatePauseReasons([{ id: "a", name: "Pausa", minutes: 15 }]),
    [{ id: "a", name: "Pausa", minutes: 15, showInSummary: false }],
  );
  assert.equal(validatePauseReasons([{id:"a",name:"Portaria",minutes:15,showInSummary:true}])[0].showInSummary,true);
  assert.throws(()=>validatePauseReasons([{id:"a",name:"Portaria",minutes:15,showInSummary:"true"}]));
  const session = {
    state: "paused",
    segment_at: "2026-01-01T10:00:00Z",
    active_seconds: 3600,
    pause_seconds: 60,
  };
  assert.deepEqual(sessionTotals(session, Date.parse("2026-01-01T10:10:00Z")), {
    active: 3600,
    pause: 660,
  });
});
test("field actions enforce dispatch, own assignment, material review, shared versions, GPS and timer lifecycle", async () => {
  const db = new PGlite(),
    g = globalThis as any,
    old = g.historyPool;
  g.historyPool = {
    query: db.query.bind(db),
    connect: async () => ({ query: db.query.bind(db), release() {} }),
  };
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
      "024_task_stages",
      "027_task_stage_assignment",
      "028_service_scheduling",
      "029_order_links",
      "030_service_schedule_visibility",
      "031_schedule_item_sources",
      "037_field_operations",
      "038_time_adjustment_requests",
      "039_material_withdrawals",
      "058_field_session_teams",
    ])
      await db.exec(
        readFileSync(
          new URL("../sql/" + name + ".sql", import.meta.url),
          "utf8",
        ),
      );
    await db.exec(`CREATE TABLE crm_order_links(proposal_id uuid,company_id int,order_id bigint);CREATE TABLE crm_proposals(id uuid,opportunity_id uuid);
 CREATE TABLE m8_ordens_servico(company_id integer,id_m8 bigint,numero_sequencia bigint,cliente_nome text,equipamento text,cliente_id bigint,observacao text);
   CREATE TABLE m8_customer_directory(company_id integer,person_id bigint,payload jsonb);
   CREATE TABLE m8_customer_localities(company_id integer,person_id bigint,address_id bigint,address_type text,street text,number text,letter text,complement text,district text,city text,state text,postal_code text,country text,present boolean);
   CREATE TABLE web_schedule_map_choices(schedule_id bigint,person_id bigint,address_id bigint);
   CREATE TABLE m8_os_produtos(company_id integer,ordem_servico_id bigint,id_m8 bigint,produto_id bigint,produto_nome text,quantidade numeric,unidade_nome text,esta_excluido boolean,aprovado text);
   CREATE TABLE integracao_m8_os_sync(company_id integer,ordem_servico_id bigint,finalized boolean,last_detail_at timestamptz);
   CREATE TABLE m8_equipment_catalog(equipment_id bigint,name text,serial text,present boolean);
   CREATE TABLE m8_order_equipment_links(company_id integer,order_id bigint,equipment_id bigint,stale boolean);
   INSERT INTO m8_ordens_servico VALUES(1,100,100,'Cliente A','Compressor',1,'Observação');
   INSERT INTO m8_os_produtos VALUES(1,100,55,11908,'Peça',2,'UN',false,'Sim');
   INSERT INTO integracao_m8_os_sync VALUES(1,100,false,now());
   INSERT INTO web_user_access(email,display_name,role,updated_by) VALUES('tech','Técnico','user','test'),('helper','Apoio','user','test'),('outsider','Outro','user','test');
   UPDATE web_service_schedule_settings SET document=document||'{"pauseReasons":[{"id":"rest","name":"Descanso","minutes":15}],"vehicles":[{"id":"v1","name":"Veículo 1"},{"id":"v2","name":"Veículo 2"}]}'::jsonb;`);
    await db.exec(`ALTER TABLE m8_ordens_servico ADD COLUMN produto_equipamento_id bigint,ADD COLUMN emissao timestamptz,ADD COLUMN data_abertura timestamptz,ADD COLUMN data_garantia timestamptz,ADD COLUMN tipo_atendimento_nome text,ADD COLUMN tipo_atendimento_id int,ADD COLUMN tipo_nome text,ADD COLUMN endereco_entrega_id bigint,ADD COLUMN endereco_entrega_nome text,ADD COLUMN ativo boolean,ADD COLUMN status text;
    ALTER TABLE m8_order_equipment_links ADD COLUMN method text;
    CREATE TABLE service_order_registries(kind text,id int,name text,warranty_description text,creates_maintenance_plan boolean,maintenance_interval_hours numeric);
    CREATE TABLE service_order_submissions(company_id int,m8_id bigint,request jsonb,header jsonb,created_at timestamptz);
    CREATE TABLE m8_equipamentos(company_id int,ordem_servico_id bigint,equipamento_produto_id bigint);`);
    await db.exec(readFileSync(new URL('../sql/093_service_execution_workflow.sql',import.meta.url),'utf8'));
    await db.exec("ALTER TABLE web_tasks ADD COLUMN followers text[] DEFAULT '{}',ADD COLUMN parent_task_id bigint,ADD COLUMN operation_position integer;CREATE FUNCTION ensure_order_process_task(integer,bigint,text) RETURNS bigint LANGUAGE sql AS 'SELECT NULL::bigint';INSERT INTO web_user_access(email,display_name,updated_by) VALUES('test','Planejador','test');");
    const schedule = (
      await db.query<any>(
        "INSERT INTO web_service_schedules(company_id,order_id,created_by) VALUES(1,100,'test') RETURNING *",
      )
    ).rows[0];
    const id = randomUUID(),
      other = randomUUID();
    await db.query(
      "INSERT INTO web_service_operations(id,schedule_id,position,document,status,updated_by) VALUES($1,$2,1,$3,'scheduled','test'),($4,$2,2,$3,'scheduled','test')",
      [
        id,
        schedule.id,
        JSON.stringify({
          responsible: "tech",
          support: ["helper"],
          vehicleId: "v1",
          date: "2026-10-01",
          time: "08:00",
          duration: 15,
          calendarId: "standard",
        }),
        other,
      ],
    );
    const location = () => ({
      latitude: -27,
      longitude: -49,
      accuracy: 10,
      at: new Date().toISOString(),
    });
    const act = (action: string, extra: any = {}, actor = "tech") =>
      fieldAction(
        {
          action,
          quantityScope: "operation",
          operationId: id,
          requestId: randomUUID(),
          location: location(),
          ...extra,
        },
        actor,
      );
    const parts = (withdrawn: any, version: any) => ({
      items: [
        { id_m8: "55", item_company: 1, item_order: "100", withdrawn, version },
      ],
    });
    assert.equal((await fieldData("tech")).rows?.length, 0);
    await assert.rejects(
      act("materials", parts(1, null)),
      (e) => (e as Error).constructor.name === "Forbidden",
    );
    await db.exec("UPDATE web_service_operations SET sent_at=now()");
    assert.equal((await fieldData("tech")).rows?.length, 2);
    assert.equal((await fieldData("helper")).rows?.length, 2);
    for (const action of ["report_save","report_return","report_send","checklist_save"]) {
      await assert.rejects(act(action, {}, "helper"), /Somente o técnico responsável/);
    }
    await assert.rejects(fieldReportPdf("helper",{operationId:id}), e=>(e as Error).constructor.name==="Forbidden");
    await assert.rejects(fieldReportPdf("helper",{scheduleId:String(schedule.id)}), e=>(e as Error).constructor.name==="Forbidden");
    const listed = (await fieldData("tech")).rows?.find((row:any) => row.id === id);
    const opened: any = await fieldData("tech",id);
    assert.equal(opened.equipmentWarrantyAlert,null);
    await db.exec("UPDATE m8_ordens_servico SET produto_equipamento_id=7 WHERE id_m8=100; INSERT INTO m8_ordens_servico(company_id,id_m8,numero_sequencia,produto_equipamento_id,emissao,data_garantia,status) VALUES(1,99,99,7,now()-interval '1 day',now()+interval '30 days','Processado');");
    const withWarranty:any=await fieldData('tech',id);
    assert.equal(withWarranty.equipmentWarrantyAlert.orderId,'99');
    assert.equal(withWarranty.equipmentWarrantyAlert.lastOrder.orderId,'99');
    await db.exec('UPDATE m8_ordens_servico SET produto_equipamento_id=NULL WHERE id_m8=100;');
    assert.ok(listed.estimated_end);
    assert.equal(opened.estimated_end,listed.estimated_end);
    assert.equal((await fieldData("outsider")).rows?.length, 0);
    await assert.rejects(
      fieldData("outsider", id),
      (e) => (e as Error).constructor.name === "Forbidden",
    );
    await assert.rejects(act("materials", parts(1,null)), /observações internas/);
    await act("info_read");
    assert.equal((await fieldData("tech",id)).infoRead,true);
    assert.equal((await fieldData("helper",id)).infoRead,false);
    await act("info_read",{},"helper");
    await act("info_read",{operationId:other});
    await assert.rejects(act("start_work"), /Confira/);
    await assert.rejects(
      act("materials", { ...parts(1, null), location: null }),
      /localização/,
    );
    await db.exec("UPDATE integracao_m8_os_sync SET last_detail_at=NULL");
    await assert.rejects(
      act("materials", parts(null, null)),
      /importação completa/,
    );
    await db.exec("UPDATE integracao_m8_os_sync SET finalized=false,last_detail_at=now()");
    // An explicitly removed link leaves a row with null targets in production.
    await db.exec("INSERT INTO web_order_links(company_id,order_id,linked_company_id,linked_order_id,updated_by) VALUES(1,100,NULL,NULL,'test')");
    assert.equal((await fieldData("tech", id)).materials?.complete, true);
    await db.exec("INSERT INTO m8_os_produtos VALUES(1,100,56,11909,'Peça adicionada depois',1,'UN',false,'Sim')");
    await assert.rejects(act("materials", parts(1,null)), /lista de peças mudou/);
    const replayVersion=(await fieldData("tech",id)).operation.version;
    await act("materials", {...parts(1,null),offline:{owner:"tech",capturedAt:new Date().toISOString(),baseVersion:replayVersion}});
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM web_service_item_usage WHERE item_id=56")).rows[0].n,0);
    await db.exec("DELETE FROM m8_os_produtos WHERE id_m8=56");
    const run={template:{id:'test',name:'Teste',stages:[{id:'s1',name:'Primeira',fields:[{id:'f1',label:'Texto',type:'text'},{id:'photo',label:'Foto',type:'photo'}]},{id:'s2',name:'Segunda',fields:[{id:'f2',label:'Texto',type:'text',required:true}]}]},stages:{s1:{status:'released',answers:{}},s2:{status:'released',answers:{}}}};
    await db.query("UPDATE web_service_operations SET document=document||$2::jsonb WHERE id=$1",[id,JSON.stringify({checklistId:'test',checklistRun:run})]);
    const inactive:any=await fieldData('tech',id);
    await assert.rejects(act('report_save',{version:inactive.operation.version,stages:[]}),/Inicie ou retome/);
    const reportSession=randomUUID();
    await db.query("INSERT INTO web_field_sessions(id,operation_id,actor,kind,state) VALUES($1,$2,'tech','work','running')",[reportSession,id]);
    const beforeSave:any=await fieldData('tech',id);
    await act('report_save',{version:beforeSave.operation.version,stages:[{stageId:'s1',answers:{f1:'Um'}},{stageId:'s2',answers:{f2:'Dois'}}]});
    const afterSave:any=await fieldData('tech',id);
    assert.equal(afterSave.operation.document.checklistRun.stages.s1.answers.f1,'Um');
    assert.equal(afterSave.operation.document.checklistRun.stages.s2.answers.f2,'Dois');
    await assert.rejects(act('report_save',{version:afterSave.operation.version,stages:[{stageId:'s1',answers:{f1:'Não persistir'}},{stageId:'inexistente',answers:{}}]}));
    assert.equal((await fieldData('tech',id) as any).operation.document.checklistRun.stages.s1.answers.f1,'Um');
    await assert.rejects(act('report_send',{version:afterSave.operation.version,stages:[{stageId:'s2',answers:{f2:''}}]}),/Texto/);
    assert.equal((await db.query<any>('SELECT state FROM web_field_sessions WHERE id=$1',[reportSession])).rows[0].state,'running');
    await act('stop',{sessionId:reportSession});
    const stopped=await fieldData('tech',id);
    await act('report_send_partial',{version:stopped.operation.version,stages:[{stageId:'s2',answers:{f2:''}}]});
    const partial:any=await fieldData('tech',id);
    assert.equal(partial.reportSubmission,null);
    assert.ok(partial.operation.document.checklistRun.partialSubmission.at);
    assert.equal(partial.operation.document.checklistRun.stages.s2.status,'released');
    await assert.rejects(act('report_send',{version:partial.operation.version}),/Texto/);
    await act('start_work',{teamMembers:['helper']});
    const beforeAutomaticStop:any=await fieldData('tech',id);
    const sendRequest=randomUUID();
    await act('report_send',{requestId:sendRequest,version:beforeAutomaticStop.operation.version,stages:[{stageId:'s2',answers:{f2:'Dois'}}]});
    await act('report_send',{requestId:sendRequest,version:beforeAutomaticStop.operation.version});
    assert.equal((await db.query<any>("SELECT count(*) count FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[id])).rows[0].count,2);
    assert.equal((await db.query<any>("SELECT count(*) count FROM web_field_events WHERE operation_id=$1 AND actor='tech' AND action='stop' AND document->>'closedByReport'='true'",[id])).rows[0].count,0);
    await db.query("INSERT INTO web_field_material_checks(operation_id,actor) VALUES($1,'helper')",[id]);
    await act('finish_full',{},'helper');
    assert.equal((await fieldData('helper',id) as any).technicianClosed,true);
    assert.equal((await db.query<any>("SELECT count(*)::int n FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[id])).rows[0].n,1);
    const runningAfterSend=(await db.query<any>("SELECT id FROM web_field_sessions WHERE operation_id=$1 AND actor='tech' AND state<>'finished'",[id])).rows[0];
    await act('stop',{sessionId:runningAfterSend.id});
    await act('start_work');
    const resumedAfterSend=(await db.query<any>("SELECT id FROM web_field_sessions WHERE operation_id=$1 AND actor='tech' AND state<>'finished'",[id])).rows[0];
    await act('stop',{sessionId:resumedAfterSend.id});
    const sent:any=await fieldData('tech',id);
    assert.equal(sent.reportSubmission.by,'tech');
    assert.ok(sent.reportSubmission.at);
    assert.ok(sent.reportSubmission.name);
    assert.equal(sent.operation.status,'executing');
    await assert.rejects(act('report_send',{version:sent.operation.version}),/planejador/);
    await assert.rejects(act('report_save',{version:sent.operation.version,stages:[]}),/planejador/);
    await assert.rejects(act('checklist_save',{version:sent.operation.version,stageId:'s1',answers:{f1:'Alterado'}}),/planejador/);
    const {updateChecklist}=await import('../lib/service-scheduling/checklist-store');
    await assert.rejects(updateChecklist(db,{action:'checklist_reopen',stageId:'s1'},sent.operation,{}, {},'tech',false),/administradores/);
    await updateChecklist(db,{action:'checklist_reopen',stageId:'s1'},sent.operation,{}, {},'planner',true);
    const reopened:any=await fieldData('tech',id);
    assert.equal(reopened.reportSubmission,null);
    await db.query("INSERT INTO web_field_sessions(id,operation_id,actor,kind,state) VALUES($1,$2,'tech','work','running')",[randomUUID(),id]);
    await act('report_save',{version:reopened.operation.version,stages:[{stageId:'s1',answers:{f1:'Corrigido'}}]});
    const corrected:any=await fieldData('tech',id);
    await db.query("UPDATE web_field_sessions SET state='finished',finished_at=now() WHERE operation_id=$1 AND state<>'finished'",[id]);
    await act('report_send',{version:corrected.operation.version});
    assert.equal((await fieldData('tech',id) as any).operation.document.checklistRun.stages.s1.answers.f1,'Corrigido');
    const {reopenReport}=await import('../lib/service-scheduling/checklist-store');
    const latest:any=await fieldData('tech',id);
    await assert.rejects(reopenReport(db,latest.operation,'tech',false),/planejador/);
    await db.query("UPDATE web_service_operations SET status='reviewed',document=$2 WHERE id=$1",[id,JSON.stringify({...latest.operation.document,checklistRun:{...latest.operation.document.checklistRun,reviewApplied:{by:'planner',at:new Date().toISOString(),meterUpdated:false}}})]);
    const calendarData=await fieldData('tech');
    assert.ok(calendarData.calendarRows?.some((row:any)=>row.id===id&&row.status==='reviewed'));
    assert.ok(!calendarData.rows?.some((row:any)=>row.id===id));
    const toReturn:any=await fieldData('tech',id);
    await db.query("INSERT INTO web_user_access(email,display_name,role,updated_by) VALUES('planner','Planejador','admin','test')");
    const {mutateSchedule}=await import('../lib/service-scheduling/store');
    const {handoffOperation}=await import('../lib/service-scheduling/workflow');
    await handoffOperation(db,toReturn.operation,schedule,'planner','reviewed');

    await assert.rejects(mutateSchedule({action:'report_reopen',scheduleId:String(schedule.id),operationId:id,version:toReturn.operation.version-1},'planner'),/outro usuário/);
    await mutateSchedule({action:'report_reopen',scheduleId:String(schedule.id),operationId:id,version:toReturn.operation.version},'planner');
    const reopenedReview:any=await fieldData('tech',id);
    assert.equal(reopenedReview.operation.status,'awaiting_review');
    assert.ok(reopenedReview.reportSubmission);
    assert.deepEqual(reopenedReview.operation.document.technicianClosures,toReturn.operation.document.technicianClosures);
    assert.deepEqual(reopenedReview.operation.document.checklistRun.stages,toReturn.operation.document.checklistRun.stages);
    assert.equal(reopenedReview.operation.document.checklistRun.reviewApplied,undefined);
    assert.equal(reopenedReview.operation.document.checklistRun.reviewHistory.at(-1).by,'planner');
    assert.ok(!(await fieldData('tech')).rows?.some((row:any)=>row.id===id));
    await assert.rejects(act('start_work'),/encerrada|revisão/);
    // A separate return while awaiting review still explicitly sends it to the technician.
    await mutateSchedule({action:'report_reopen',scheduleId:String(schedule.id),operationId:id,version:reopenedReview.operation.version},'planner');
    const returned:any=await fieldData('tech',id);
    assert.equal(returned.operation.status,'executing');
    assert.ok((await fieldData('tech')).rows?.some((row:any) => row.id === id));
    assert.equal(returned.reportSubmission,null);
    assert.ok(Object.values(returned.operation.document.checklistRun.stages).every((stage:any)=>stage.status==='released'));
    assert.equal(returned.operation.document.checklistRun.submissionHistory.length,1);
    assert.equal(returned.operation.document.checklistRun.reviewHistory.at(-1).by,'planner');
    assert.equal(returned.operation.document.checklistRun.reviewApplied,undefined);
    const reopenedTask=(await db.query<any>("SELECT t.status,t.source_resolved FROM web_tasks t JOIN web_service_operation_workflows w ON w.task_id=t.id WHERE w.operation_id=$1",[id])).rows[0];
    assert.equal(reopenedTask.status,'in_progress');assert.equal(reopenedTask.source_resolved,false);

    await assert.rejects(mutateSchedule({action:'operation',scheduleId:String(schedule.id),operationId:id,version:returned.operation.version,document:{...returned.operation.document,equipmentId:'8'}},'planner'),/equipamento não pode ser alterado/);

    await db.exec(`CREATE TABLE web_service_checklist_photos(id bigserial PRIMARY KEY,operation_id uuid,stage_id text,field_id text,filename text,mime text,content bytea,created_by text);`);
    const {saveChecklistPhoto}=await import('../lib/service-scheduling/checklist-photos');
    const sharp=(await import('sharp')).default;
    const bytes=await sharp({create:{width:10,height:10,channels:3,background:'#ffffff'}}).png().toBuffer();
    await db.query("INSERT INTO web_field_sessions(id,operation_id,actor,kind,state) VALUES($1,$2,'tech','work','running')",[randomUUID(),id]);
    const photo=await saveChecklistPhoto(id,'s1','photo',new File([new Uint8Array(bytes)],'foto.png',{type:'image/png'}),'tech');
    await act('report_save',{version:returned.operation.version,stages:[{stageId:'s1',answers:{f1:'Editado após devolução',photo:[String(photo.id)]}}]});
    await db.query("UPDATE web_field_sessions SET state='finished',finished_at=now() WHERE operation_id=$1 AND state<>'finished'",[id]);
    const edited:any=await fieldData('tech',id);
    assert.equal(edited.operation.document.checklistRun.stages.s1.answers.f1,'Editado após devolução');
    assert.deepEqual(edited.operation.document.checklistRun.stages.s1.answers.photo,[String(photo.id)]);
    const {prepareChecklistSubmission}=await import('../lib/service-scheduling/checklist-store');
    const {reviewChecklist}=await import('../lib/service-scheduling/checklist-review');
    const newSubmission=prepareChecklistSubmission(edited.operation.document.checklistRun,'tech',edited.operation.document);
    const rereviewed=await reviewChecklist(db,{...edited.operation,document:{...edited.operation.document,technicianClosures:Object.fromEntries([edited.operation.document.responsible,...(edited.operation.document.support||[])].map(email=>[email,{at:new Date().toISOString()}])),checklistRun:newSubmission}},schedule,{},'planner');
    assert.equal(rereviewed.checklistRun.reviewApplied.by,'planner');
    assert.equal(rereviewed.checklistRun.stages.s1.answers.f1,'Editado após devolução');


    await assert.rejects(reopenReport(db,{...latest.operation,status:'completed'},'planner',true),/concluídas/);
    await db.query("DELETE FROM web_field_material_checks WHERE operation_id=$1 AND actor='helper'",[id]);
    let detail: any = await fieldData("helper", id);
    assert.equal(detail.operation.document.checklistRun, undefined);
    assert.deepEqual(detail.settings.document.checklists, []);
    assert.equal(detail.checked, false);
    assert.equal(detail.materials.items[0].usage.position, 1);
    assert.equal(Number(detail.materials.items[0].usage.withdrawn), 1);
    await assert.rejects(
      act("materials", parts(2, null), "helper"),
      /Outro técnico/,
    );
    await act("materials", parts(1, 1), "helper");
    await db.exec("UPDATE m8_os_produtos SET quantidade=1; UPDATE web_service_item_usage SET allocations=NULL");
    // Legacy withdrawals remain attributed to their original operation.
    await assert.rejects(act("materials", { ...parts(0.5, 1), operationId: other }), /Saldo insuficiente|ajuste da reserva/);
    await assert.rejects(act("materials", { ...parts(0.5, 1), quantityScope: undefined }), /Atualize a página/);
    await act("materials", { ...parts(0, 1), operationId: other });
    assert.equal(Number((await fieldData("tech", id)).materials?.items[0].usage.withdrawn), 1);
    // A return preserves gross history: increase the reservation before another withdrawal.
    await act("materials", parts(0.5, 1));
    await assert.rejects(act("materials", { ...parts(0.5, 1), operationId: other }), /Outro técnico/);
    await assert.rejects(act("materials", { ...parts(0.5, 2), operationId: other }), /ajuste da reserva/);
    await db.exec("UPDATE m8_os_produtos SET quantidade=1.5");
    await act("materials", { ...parts(0.5, 2), operationId: other });
    let shared: any = (await fieldData("tech", id)).materials?.items[0].usage;
    assert.equal(Number(shared.withdrawn), 1);
    assert.deepEqual(shared.allocations.map((row: any) => row.quantity), [0.5, 0.5]);
    assert.ok(shared.allocations.every((row: any) => row.by === 'tech' && row.at));
    await assert.rejects(act("materials", parts(0.6, 3)), /Saldo insuficiente|ajuste da reserva/);
    await assert.rejects(act("materials", parts(0.0001, 3)), /três casas/);
    // A return changes only the current operation's allocation.
    await act("materials", { ...parts(0, 3), operationId: other });
    shared = (await fieldData("tech", id)).materials?.items[0].usage;
    assert.equal(Number(shared.withdrawn), 0.5);
    assert.equal(shared.allocations.length, 2);
    assert.equal(shared.allocations.find((row:any)=>row.operationId===other).gross,0.5);
    assert.equal(shared.allocations.find((row:any)=>row.operationId===other).returned,0.5);
    assert.equal(shared.allocations[0].operationId, id);
    await assert.rejects(act("materials", parts(1, 4)), /ajuste da reserva/);
    await db.exec("UPDATE m8_os_produtos SET quantidade=2");
    await act("materials", parts(1, 4));
    await db.exec("UPDATE web_service_item_usage SET used=1");
    await assert.rejects(act("materials", parts(0, 5)), /já utilizada/);
    await db.exec("UPDATE web_service_item_usage SET used=NULL");
    const grossBefore: any = (await fieldData("tech",id)).materials?.items[0].usage;
    const ownBefore = grossBefore.allocations.find((row:any)=>row.operationId===id);
    const grossReturn:any = {...parts(null,grossBefore.version),quantityMode:"gross"};
    grossReturn.items[0].returned = ownBefore.returned + 0.25;
    await act("materials",grossReturn);
    const afterReturn:any = (await fieldData("tech",id)).materials?.items[0].usage;
    const ownAfter=afterReturn.allocations.find((row:any)=>row.operationId===id);
    assert.equal(ownAfter.gross,ownBefore.gross);
    assert.equal(ownAfter.returned,ownBefore.returned+0.25);
    assert.equal(ownAfter.quantity,ownBefore.quantity-0.25);
    const correction:any={...parts(null,afterReturn.version),quantityMode:"gross"};
    correction.items[0].returned=ownBefore.returned;
    await act("materials",correction);
    const correctedReturn:any=(await fieldData("tech",id)).materials?.items[0].usage;
    assert.equal(correctedReturn.allocations.find((r:any)=>r.operationId===id).returned,ownBefore.returned);
    assert.equal(correctedReturn.allocations.find((r:any)=>r.operationId===id).gross,ownBefore.gross);


    await db.query('DELETE FROM web_field_sessions WHERE operation_id=$1',[id]);
    const requestId = randomUUID();
    await act("start_work", { requestId });
    await act("start_work", { requestId });
    assert.equal(
      (await db.query("SELECT * FROM web_field_sessions")).rows.length,
      1,
    );
    await assert.rejects(act("start_work", { operationId: other }), /Finalize/);
    let session = (
      await db.query<any>(
        "SELECT * FROM web_field_sessions WHERE state<>'finished'",
      )
    ).rows[0];
    await db.exec(
      "UPDATE web_field_sessions SET segment_at=now()-interval '1 hour'",
    );
    await assert.rejects(
      act("pause", { sessionId: session.id, reasonId: "missing" }),
      /causa/,
    );
    await act("pause", { sessionId: session.id, reasonId: "rest" });
    await assert.rejects(act("finish_full"), /envio completo/);
    await db.exec(
      "UPDATE web_field_sessions SET segment_at=now()-interval '15 minutes'",
    );
    await act("pause_ack", { sessionId: session.id });
    await act("resume", { sessionId: session.id });
    await act("stop", { sessionId: session.id });
    session = (await db.query<any>("SELECT * FROM web_field_sessions")).rows[0];
    assert.equal(session.state, "finished");
    assert.ok(Number(session.active_seconds) >= 3600);
    assert.ok(Number(session.pause_seconds) >= 900);
    const event = (
      await db.query<any>(
        "SELECT * FROM web_service_operation_events WHERE action='work_log' ORDER BY id DESC LIMIT 1",
      )
    ).rows[0];
    assert.ok(Number(event.hours) >= 1 && Number(event.hours) < 1.02);
    // An old offline acknowledgement had no vehicle. Planning assigned v1
    // later, so replay of the saved trip must use that assignment without
    // rewriting or discarding the technician's queued records.
    await db.query("UPDATE web_field_events SET document=jsonb_set(document,'{vehicleId}','null'::jsonb) WHERE operation_id=$1 AND actor='tech' AND action='info_read'",[id]);
    await assert.rejects(act('start_travel',{odometer:800,vehicleId:''}),/Confirme nas Informações/);
    const offlineVersion=(await fieldData('tech',id)).operation.version;
    await act('start_travel',{odometer:800,vehicleId:'',offline:{owner:'tech',capturedAt:new Date().toISOString(),baseVersion:offlineVersion}});
    const recoveredTrip=(await db.query<any>("SELECT id,vehicle_id FROM web_field_sessions WHERE operation_id=$1 AND state='running'",[id])).rows[0];
    assert.equal(recoveredTrip.vehicle_id,'v1');
    await act('stop',{sessionId:recoveredTrip.id,odometer:801});
    await act('info_read',{vehicleId:'v2'});
    assert.equal((await fieldData('tech',id)).actualVehicleId,'v2');
    assert.equal((await fieldData('tech',id)).operation.document.vehicleId,'v1');
    assert.equal((await fieldData('helper',id)).actualVehicleId,'v1');
    await assert.rejects(act('info_read',{vehicleId:'invalid'}),/Selecione o veículo/);
    await act("start_travel", { odometer: 1000 });
    session = (
      await db.query<any>(
        "SELECT * FROM web_field_sessions WHERE state<>'finished'",
      )
    ).rows[0];
    assert.equal(session.vehicle_id,'v2');
    await assert.rejects(act('info_read',{vehicleId:'v1'}),/Encerre o deslocamento/);
    await assert.rejects(
      act("stop", { sessionId: session.id, odometer: 999 }),
      /menor/,
    );
    await act("stop", { sessionId: session.id, odometer: 1010 });
    await assert.rejects(act("finish_full", {}, "helper"), /Atividade/);
    await assert.rejects(act("finish_partial"), /não está mais disponível/);
    await act("start_work");
    session = (
      await db.query<any>(
        "SELECT * FROM web_field_sessions WHERE state<>'finished'",
      )
    ).rows[0];
    await act("stop", { sessionId: session.id });
    await assert.rejects(act("finish_partial"), /não está mais disponível/);
    assert.ok((await fieldData("tech")).rows?.some((row: any) => row.id === id));
    await act("start_work");
    await act("start_work", {}, "helper");
    assert.deepEqual((await fieldData("helper", id)).finishPending, []);
    await act("finish_full", {}, "helper");
    assert.equal((await fieldData("tech", id)).operation.status, "executing");
    assert.equal((await fieldData("tech")).active?.state, "running");
    const responsibleSession = (await fieldData("tech")).active;
    await act("stop", { sessionId: responsibleSession.id });
    const pendingFinish: any = await fieldData("tech", id);
    assert.ok(pendingFinish.finishPending.some((v: string) => v.startsWith("Relatório:")));
    await assert.rejects(act("finish_full"), /envio completo/);
    await act("report_send_partial", { version: pendingFinish.operation.version });
    await assert.rejects(act("finish_full"), /envio completo/);
    const readyReport: any = await fieldData("tech", id);
    await assert.rejects(act("report_return",{version:readyReport.operation.version,reason:"Checklist incorreto",confirmDiscard:true}),/Após o envio/);
    await act("report_send", { version: readyReport.operation.version });
    const sentReport:any=await fieldData("tech",id);
    await assert.rejects(act("report_return",{version:sentReport.operation.version,reason:"Checklist incorreto",confirmDiscard:true}),/Após o envio/);
    assert.deepEqual(sentReport.finishPending, []);
    await act("start_work");
    await act("finish_full");
    const waitingTeam:any=await fieldData('tech',id);
    assert.equal(waitingTeam.operation.status,'awaiting_review');
    assert.equal(waitingTeam.technicianClosed,true);
    assert.deepEqual(waitingTeam.pendingTechnicians,[]);
    assert.ok(waitingTeam.operation.document.technicianClosures.helper);
    assert.ok(!(await fieldData('helper')).rows?.some((row:any)=>row.id===id));
    await assert.rejects(act('start_work'),/encerrada|revisão/);
    const beforeClosedMaterials=JSON.stringify((await fieldData('tech',id)).materials);
    await assert.rejects(act('materials',parts(0,1)),/Operação finalizada/);
    assert.equal(JSON.stringify((await fieldData('tech',id)).materials),beforeClosedMaterials);
    const visible = (await fieldData("tech")).rows || [];
    assert.ok(!visible.some((row: any) => row.id === id));
    assert.ok(visible.some((row: any) => row.id === other));
    await assert.rejects(act("start_work"), /encerrada|revisão/);
    const { checklistPdf, ChecklistPdfPending } = await import('../lib/service-scheduling/checklist-pdf');
    await assert.rejects(checklistPdf(id, 'planner'), ChecklistPdfPending);
    await db.query("UPDATE web_service_operations SET status='reviewed' WHERE id=$1", [id]);
    await assert.rejects(fieldReportPdf('outsider',{operationId:id}),e=>(e as Error).constructor.name==='Forbidden');
    await assert.rejects(fieldReportPdf('outsider',{scheduleId:String(schedule.id)}));
    const ownPdf=await fieldReportPdf('tech',{operationId:id});
    assert.ok(ownPdf.bytes.length>0);
    const osPdf=await fieldReportPdf('tech',{scheduleId:String(schedule.id)});
    assert.ok(osPdf.bytes.length>0);
    await assert.rejects(checklistPdf(id, 'planner'), ChecklistPdfPending); // Order review is still pending.

    // Return a draft to planning without erasing time records or material allocations.
    await db.exec(`CREATE TABLE IF NOT EXISTS web_service_checklist_photos(id bigint,operation_id uuid);`);
    await db.query("UPDATE web_service_operations SET status='executing',document=document||$2::jsonb WHERE id=$1",[id,JSON.stringify({technicianClosures:{},checklistId:'wrong',checklistRun:{template:{name:'Wrong',stages:[{id:'s',name:'Etapa',fields:[{id:'f',label:'Campo',type:'text'}]}]},stages:{s:{status:'released',answers:{f:'discard'}}}}})]);
    const beforeReturn=(await db.query<any>('SELECT * FROM web_service_operations WHERE id=$1',[id])).rows[0];
    await assert.rejects(act('report_return',{version:beforeReturn.version,reason:'Checklist incorreto',confirmDiscard:true},'helper'),/responsável/);
    await assert.rejects(act('report_return',{version:beforeReturn.version,reason:'Checklist incorreto'}),/Confirme/);
    await assert.rejects(act('report_return',{version:beforeReturn.version-1,reason:'Checklist incorreto',confirmDiscard:true}),/alterada/);
    const openReturnSession=randomUUID();
    await db.query("INSERT INTO web_field_sessions(id,operation_id,actor,kind,state) VALUES($1,$2,'tech','work','paused')",[openReturnSession,id]);
    await assert.rejects(act('report_return',{version:beforeReturn.version,reason:'Checklist incorreto',confirmReturn:true}),/Finalize os apontamentos ativos/);
    await db.query("UPDATE web_field_sessions SET state='finished',finished_at=now() WHERE id=$1",[openReturnSession]);
    const sessionsBefore=(await db.query<any>('SELECT count(*) AS count FROM web_field_sessions WHERE operation_id=$1',[id])).rows[0].count;
    await act('report_return',{version:beforeReturn.version,reason:'Checklist incorreto',confirmReturn:true,stages:[{stageId:'s',answers:{f:'Preservar rascunho ao devolver'}}],offline:{owner:'tech',capturedAt:new Date().toISOString(),baseVersion:beforeReturn.version}});
    const returnedOperation=(await db.query<any>('SELECT * FROM web_service_operations WHERE id=$1',[id])).rows[0];
    assert.equal(returnedOperation.sent_at,null);
    assert.equal(returnedOperation.document.equipmentLocked,false);
    assert.equal(returnedOperation.document.checklistRun.stages.s.answers.f,"Preservar rascunho ao devolver");
    assert.equal(returnedOperation.document.checklistReturn.reason,'Checklist incorreto');
    assert.equal(returnedOperation.status,'scheduled');
    assert.equal((await db.query<any>('SELECT count(*) AS count FROM web_field_sessions WHERE operation_id=$1',[id])).rows[0].count,sessionsBefore);
    assert.ok(!(await fieldData('tech')).rows?.some((r:any)=>r.id===id));
    await assert.rejects(act('report_save',{version:returnedOperation.version,stages:[]}),e=>(e as Error).constructor.name==='Forbidden');

    const events = (await db.query<any>("SELECT * FROM web_field_events")).rows;
    assert.ok(events.length > 10);
    assert.ok(events.every((e) => e.latitude === -27 && e.longitude === -49));
    // No materials is still a real, recorded confirmation.
    await db.exec("DELETE FROM m8_os_produtos");
    await act("materials", { operationId: other, items: [] });
    await assert.rejects(act("finish_full", { operationId: other }), /Atividade/);
    await act("start_work", { operationId: other });
    const lastSession = (await db.query<any>("SELECT id FROM web_field_sessions WHERE state<>'finished'")).rows[0];
    await act("stop", { operationId: other, sessionId: lastSession.id });
    await act("finish_full", { operationId: other });
    assert.equal((await fieldData("tech")).rows?.length, 0);
  } finally {
    g.historyPool = old;
    await db.close();
  }
});
