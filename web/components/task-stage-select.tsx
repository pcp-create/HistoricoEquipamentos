"use client";
import {reportTaskStage} from "@/lib/tasks/report-stage";
import {commercialStageName} from "@/lib/tasks/process-flow";
import TaskProcessStage, {TaskStartProposal} from "./task-process-stage";
import ActionNotice from "./action-notice";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/client-api-cache";
export default function TaskStageSelect({
  task,
  onChange,
  disabled,
}: {
  task: any;
  onChange: (id: string | null) => void;
  disabled: boolean;
}) {
  const [stages, setStages] = useState<any[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true);
    setError("");
    try {
      const r = await apiFetch("/api/task-stages");
      const b = await r.json();
      if (!r.ok) throw Error(b.error || "Não foi possível carregar as etapas.");
      setStages(b.stages);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if(!task.process_managed||task.source_key?.startsWith("manual:schedule-operation:"))void load();
  }, [task.process_managed]);
  const groups = new Map<string, { name: string; stages: any[] }>();
  for (const stage of [...stages].sort(
    (a, b) =>
      a.job_title.localeCompare(b.job_title, "pt-BR") ||
      a.sort_order - b.sort_order,
  )) {
    const key = stage.job_title.trim().toLowerCase();
    if (!groups.has(key))
      groups.set(key, { name: stage.job_title, stages: [] });
    groups.get(key)!.stages.push(stage);
  }
  const selected = stages.find((s) => s.id === task.stage_id),
    same = selected
      ? groups.get(selected.job_title.trim().toLowerCase())!.stages
      : [],
    index = same.findIndex((s) => s.id === task.stage_id),
    next = index >= 0 ? same[index + 1] : null;
  function selectStage(id:string|null){
    const stage=stages.find(s=>s.id===id);
    if(stage&&commercialStageName(stage.name)){
      if(window.confirm('Para geração da proposta é necessário uma oportunidade. Você deseja criar a oportunidade?'))window.location.assign(`/crm?tab=opportunities&taskOpportunity=${task.id}`);
      return;
    }
    onChange(id);
  }
  const reviewAction=reportTaskStage(task);
  if(reviewAction)return <div className="task-stage-field"><strong>Etapa da tratativa</strong><span>{reviewAction}</span><small>Ação definida na revisão do relatório técnico. Independente do Status Fluxo da OS.</small><TaskStartProposal task={task} disabled={disabled}/></div>;
  if(task.process_managed)return <><TaskProcessStage task={task} disabled={disabled}/>
    {task.source_key?.startsWith('manual:schedule-operation:')&&<label>Liberação da OS
      <select aria-label="Liberação da OS" value="" disabled={disabled||loading} onChange={e=>{if(e.target.value)onChange(e.target.value);}}>
        <option value="">Selecione a liberação</option>
        {stages.filter(s=>['liberado para baixa interna','liberado para faturamento'].includes(s.name.trim().toLowerCase())).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select><small>A liberação exige a revisão das operações e a conferência das pendências.</small>
      {error&&<small role="alert">{error}</small>}
    </label>}
  </>;
  return (
    <div className="task-stage-field">
      <label>
        Etapa
        <div className="task-stage-picker">
          <select
            aria-label="Etapa da tarefa"
            value={task.stage_id || ""}
            disabled={disabled || loading || !!error}
            onChange={(e) => selectStage(e.target.value || null)}
          >
            <option value="">
              {loading ? "Carregando etapas…" : "Sem etapa"}
            </option>
            {task.stage_id && !selected && (
              <option value={task.stage_id}>Etapa atual</option>
            )}
            {[...groups.entries()].map(([key, g]) => (
              <optgroup key={key} label={g.name}>
                {g.stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sort_order}. {s.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            aria-label="Avançar para a próxima etapa"
            title={
              next
                ? `Avançar para ${next.name}`
                : selected
                  ? "Última etapa deste cargo"
                  : "Selecione uma etapa"
            }
            disabled={disabled || loading || !!error || !next}
            onClick={() => next && selectStage(next.id)}
          >
            <ArrowRight size={18} />
          </button>
        </div>
      </label>
      {error ? (
        <ActionNotice type="error" actions={<><button type="button" disabled={disabled} onClick={() => void load()}>
            Tentar novamente
          </button></>} onClose={()=>setError('')}>{error}</ActionNotice>
      ) : !loading && !stages.length ? (
        <small>Nenhuma etapa cadastrada nas configurações de tarefas.</small>
      ) : (
        <small>
          {selected
            ? `Cargo: ${selected.job_title}${!next ? " · Última etapa" : ""}`
            : "Selecione uma etapa entre os cargos configurados."}
        </small>
      )}
      <TaskStartProposal task={task} disabled={disabled}/>
    </div>
  );
}
