/* Shared by the service worker and regression tests. No server state is mutated here. */
function projectField(home, detail, body) {
  const at = body.offline.capturedAt,
    op = detail.operation,
    action = body.action;
  if (op.document.responsible !== home.email &&
      (/^(report_|checklist_)/.test(action)))
    throw new Error("Somente o técnico responsável pode acessar o relatório.");
  const submitted=!!(detail.reportSubmission||op.document.checklistRun?.submission);
  if(action==='materials'&&['awaiting_review','reviewed','completed'].includes(op.status))throw Error('Operação finalizada. Peças disponíveis somente para consulta; devoluções não são permitidas.');
  const returnsOnly=submitted;
  if(op.document.technicianClosures?.[home.email]||['awaiting_review','reviewed','completed'].includes(op.status))throw Error('Operação encerrada. Novos apontamentos não são permitidos.');
  if(action==='report_send_partial'&&(detail.active||home.active)?.operation_id===op.id)throw Error('Finalize o apontamento aberto antes de enviar o relatório.');
  if (action === "report_send") {
    const run = op.document.checklistRun;
    if (!run?.template) throw Error("Baixe o checklist antes de enviar o relatório.");
    for (const stage of run.template.stages || []) {
      const draft = (body.stages || []).find(item => item.stageId === stage.id);
      const answers = draft?.answers || run.stages?.[stage.id]?.answers || {};
      const fields = [...(stage.fields || []), ...(stage.groups || []).flatMap(group => group.fields || [])];
      for (const field of fields) {
        const value = answers[field.id];
        if(['flag','flag2','flag3','flag4'].includes(field.type)&&String(value).trim().toUpperCase()==='NOK'){
          const details=draft?.details||run.stages?.[stage.id]?.details||{};
          if(!details[field.id]?.photos?.length)throw Error('Anexe uma foto do item a substituir: '+field.label+' (NOK).');
        }
        if (field.required && (value == null || typeof value === "string" && !value.trim() || Array.isArray(value) && !value.length))
          throw Error("Preencha: " + field.label + ".");
      }
    }
  }
  if(action==='finish_full'&&op.document.responsible===home.email&&op.document.checklistId&&!submitted)throw Error('Conclua e envie o relatório antes de encerrar.');
  let active = home.active,
    closed = null;
  const same = active?.operation_id === op.id;
  if(action==='finish_full'&&same){
    if(active.kind!=='work')throw Error('Finalize o deslocamento informando o odômetro antes de encerrar a operação.');

    const seconds=Math.max(0,(Date.parse(at)-Date.parse(active.segment_at))/1000);
    if(active.state==='running')active.active_seconds=Number(active.active_seconds)+seconds;else active.pause_seconds=Number(active.pause_seconds)+seconds;
    active.segment_at=at;
    detail.progress={...detail.progress,work:true};
    detail.pause_history_seconds=Number(detail.pause_history_seconds||0)+Number(active.pause_seconds||0);
    closed={...active,state:'finished',finished_at:at,closedByFinish:true};active=null;
  }
  if (action === "info_read") {
    if(body.vehicleId!==undefined){
      if(body.vehicleId&&!detail.settings?.document?.vehicles?.some(v=>v.id===body.vehicleId))throw Error('Selecione o veículo que será utilizado no atendimento.');
      if(active?.kind==='travel'&&active.operation_id===op.id&&active.vehicle_id!==body.vehicleId)throw Error('Encerre o deslocamento antes de alterar o veículo utilizado.');
      detail.actualVehicleId=body.vehicleId;
    }
    detail.infoRead = true;
  }
  if (action === "materials") {
    detail.checked = true;
    for (const item of detail.materials?.items || []) {
      const patch = body.items?.find(
        (p) =>
          p.item_company === item.item_company &&
          p.item_order === item.item_order &&
          String(p.id_m8 ?? p.item_id) === String(item.id_m8 ?? item.item_id),
      );
      if (patch) {
        const usage = item.usage;
        const allocations = Array.isArray(usage?.allocations)
          ? usage.allocations
          : [
              ...(Number(usage?.withdrawn) > 0
                ? [
                    {
                      operationId: usage.operation_id || null,
                      quantity: Number(usage.withdrawn),
                      position: usage.position,
                      by: usage.updated_by,
                      name: usage.display_name,
                      at: usage.updated_at,
                    },
                  ]
                : []),
            ];
        const previous = allocations.find(a => a.operationId === op.id);
        const own = Number(previous?.quantity || 0);
        const oldReturned = Number(previous?.returned || 0);
        const oldGross = Number(previous?.gross ?? own + oldReturned);
        const allReturned=allocations.reduce((sum,a)=>sum+Number(a.returned||0),0);
        const returnMinimum=Math.min(oldReturned,Math.max(0,Math.round((Number(item.received?.quantity||0)-(Number(item.returnedTotal??allReturned)-oldReturned))*1000)/1000));
        const raw = patch.withdrawn;
        const gross = raw == null ? oldGross : body.quantityMode === "gross" ? raw : raw >= own ? oldGross + raw - own : oldGross;
        const returned = body.quantityMode === "gross" ? (patch.returned ?? oldReturned) : raw == null ? oldReturned : oldReturned + Math.max(0,own - raw);
        if(returnsOnly&&gross!==oldGross)throw Error('Após o envio do relatório, somente devoluções são permitidas.');
        if ([gross,returned].some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0||v>1e9||Math.abs(v-Math.round(v*1000)/1000)>1e-9)||gross<oldGross||returned<returnMinimum||returned>gross)
          throw Error("Confira as quantidades retiradas e devolvidas.");
        const accumulated = Math.round((allocations.reduce((sum,a)=>sum+Number(a.gross??Number(a.quantity||0)+Number(a.returned||0)),0)-oldGross+gross)*1000)/1000;
        if(gross>oldGross && accumulated>Number(item.quantidade))throw Error("A retirada acumulada ultrapassa a quantidade reservada. Solicite o ajuste da reserva antes de continuar.");
        if(gross===oldGross&&returned===oldReturned)continue;
        const net = Math.round((gross-returned)*1000)/1000;
        const nextTotal = Math.round((Number(usage?.withdrawn||0)-own+net)*1000)/1000;
        if(net>own && nextTotal>Number(item.quantidade))throw Error("Saldo insuficiente para esta retirada.");
        if(nextTotal<Number(usage?.used||0))throw Error("Não é possível devolver uma quantidade já utilizada.");
        const remaining = allocations.filter(a=>a.operationId!==op.id);
        remaining.push({operationId:op.id,position:op.position,quantity:net,gross,returned,
          by:previous?.by||home.email,name:previous?.name||home.displayName,at:previous?.at||at});
        item.returnedTotal = Math.round((Number(item.returnedTotal??allReturned)-oldReturned+returned)*1000)/1000;
        item.usage = {
          ...usage,
          withdrawn:
            Math.round(
              (Number(usage?.withdrawn || 0) - own + net) * 1000,
            ) / 1000,
          allocations: remaining,
          operation_id: op.id,
          version: Number(usage?.version || 0) + 1,
        };
      }
    }
  }
  if (action === "start_work" || action === "start_travel") {
    if (active?.operation_id===op.id&&active.kind!=='work')
      throw Error(
        "Finalize o apontamento em andamento antes de iniciar outro.",
      );
    active = {
      id: body.requestId,
      operation_id: op.id,
      actor: home.email,
      kind: action === "start_work" ? "work" : "travel",
      state: "running",
      started_at: at,
      segment_at: at,
      active_seconds: 0,
      pause_seconds: 0,
      pause_history_seconds: Number(detail.pause_history_seconds||0),
      odometer_start: body.odometer,
      vehicle_id: detail.actualVehicleId ?? op.document.vehicleId ?? null,
    };
  }
  if (["pause", "resume", "stop", "pause_ack"].includes(action)) {
    if (!same || active.id !== body.sessionId)
      throw Error("O apontamento mudou. Atualize a tela.");
    const seconds = Math.max(
      0,
      (Date.parse(at) - Date.parse(active.segment_at)) / 1000,
    );
    if (action === "pause_ack") active.pause_alert_at = at;
    else {
      if (active.state === "running")
        active.active_seconds = Number(active.active_seconds) + seconds;
      else active.pause_seconds = Number(active.pause_seconds) + seconds;
      active.segment_at = at;
      if (action === "pause") {
        active.state = "paused";
        active.pause_reason = detail.settings.document.pauseReasons.find(
          (r) => r.id === body.reasonId,
        );
        active.pause_alert_at = at;
      }
      if (action === "resume") {
        active.state = "running";
        active.pause_reason = null;
        active.pause_alert_at = null;
      }
      if (action === "stop") {
        detail.progress = { ...detail.progress, [active.kind]: true };
        detail.pause_history_seconds=Number(detail.pause_history_seconds||0)+Number(active.pause_seconds||0);
        closed = {
          ...active,
          state: "finished",
          finished_at: at,
          odometer_end: body.odometer,
        };
        active = null;
      }
    }
  }
  if (
    [
      "report_save",
      "report_return",
      "report_send",
      "report_send_partial",
      "checklist_save",
      "checklist_submit",
    ].includes(action)
  ) {
    if (!["report_return","report_send","report_send_partial"].includes(action)&&(!same || active.kind !== "work" || active.state !== "running"))
      throw Error("Inicie ou retome a atividade para preencher o relatório.");
    const run = op.document.checklistRun;
    const emptyReturn = action === "report_return" && !run && (!body.stages || Array.isArray(body.stages) && body.stages.length === 0);
    if (!run && !emptyReturn) throw Error("Baixe o checklist antes de ficar sem internet.");
    for (const stage of emptyReturn ? [] : body.stages || [body]) {
      if (!stage.stageId) continue;
      run.stages[stage.stageId] = {
        ...run.stages[stage.stageId],
        answers: stage.answers,
        details: stage.details,
      };
      run.equipmentId = stage.equipmentId;
      run.meterDate = stage.meterDate;
    }
    if (action === "report_send") {
      op.document.requireTechnicianClosure=true;op.document.technicianClosures={...op.document.technicianClosures};
      run.submission = { at, by: home.email, name: home.displayName };
      detail.reportSubmission = run.submission;
    }
  }
  if (action === "report_return") {
    if(same&&active)throw Error("Finalize o apontamento antes de devolver o relatório.");
    op.status = "planning";
  }
  else if (action === "finish_full") {
    if(op.document.responsible===home.email&&op.document.checklistId&&!submitted)throw Error('Conclua e envie o relatório antes de encerrar.');
    op.document.requireTechnicianClosure=true;
    op.document.technicianClosures={...op.document.technicianClosures,[home.email]:{at,by:home.email}};
    detail.technicianClosed=true;
    const pending=[...new Set([op.document.responsible,...(op.document.support||[])].filter(Boolean))].filter(email=>!op.document.technicianClosures[email]);
    detail.pendingTechnicians=pending;
    op.status=pending.length?'executing':'awaiting_review';
  }
  else if (action !== "info_read"&&!(action==="materials"&&returnsOnly)) op.status = "executing";
  // The server resolves exact versions through the preceding request receipt.
  if (action !== "info_read") op.version = Number(op.version) + 1;
  home.active = active;
  detail.active = active;
  for (const row of [...(home.rows || []), ...(home.calendarRows || [])]) {
    if (row.id === op.id) {
      row.version = op.version;
      row.status = op.status;
      row.checked = detail.checked;row.technician_closed=!!op.document.technicianClosures?.[home.email];
    }
  }
  if (action === "finish_full" || action === "report_return")
    home.rows = home.rows.filter((r) => r.id !== op.id);
  detail.finishPending = [];
  if (!detail.infoRead)
    detail.finishPending.push(
      "Informações: leia e confirme as observações internas.",
    );
  if (!detail.checked || !detail.materials?.complete)
    detail.finishPending.push("Peças: conclua a conferência dos materiais.");
  if (!detail.progress?.work&&!(active?.operation_id===op.id&&active.kind==='work'))
    detail.finishPending.push(
      "Atividade: registre e conclua um apontamento de atividade.",
    );
  if (active?.operation_id===op.id&&active.kind!=='work')
    detail.finishPending.push(
      "Apontamentos: finalize os apontamentos em andamento.",
    );
  if (op.document.responsible === home.email && op.document.checklistId && !detail.reportSubmission)
    detail.finishPending.push("Relatório: conclua e envie o relatório.");
  detail.history = [
    {
      action,
      created_at: at,
      display_name: home.displayName,
      document: { offline: true },
    },
    ...(detail.history || []),
  ];
  return { home, detail, session: closed || active };
}
if (typeof module !== "undefined") module.exports = { projectField };
