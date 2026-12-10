import {businessMilliseconds} from '../crm/business-time';
import {reportTaskStage} from "./report-stage";
export const taskColumns = {
  pending: "Pendentes",
  in_progress: "Em andamento",
  overdue: "Atrasadas",
  completed: "Concluídas",
} as const;
export type TaskColumn = keyof typeof taskColumns;
export function taskColumn(
  task: {
    status: string;
    due_at?:string|null;
    process_deadline_managed?:boolean;
    deadline_clock?:string;
    kanban_column?: string | null;
    due_date?: string | Date | null;
  },
  today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }),
): TaskColumn {
  if (task.status === "completed") return "completed";
  if(task.process_deadline_managed)return task.due_at && (task.deadline_clock==="business"?businessMilliseconds(Date.parse(task.due_at),Date.now())>0:Date.parse(task.due_at)<Date.now())?"overdue":task.status==="in_progress"?"in_progress":"pending";
  const due =
    task.due_date instanceof Date
      ? task.due_date.toISOString().slice(0, 10)
      : task.due_date?.slice(0, 10);
  if (due && due < today) return "overdue";
  if (
    task.kanban_column &&
    ["pending", "in_progress", "overdue"].includes(task.kanban_column)
  )
    return task.kanban_column as TaskColumn;
  return task.status === "in_progress" ? "in_progress" : "pending";
}

/** Macro stages follow the furthest linked process, never the editable manual stage. */
export const taskMacroColumns: [string, string][] = [
  ["visit", "Visita"],
  ["opportunity", "Oportunidade"],
  ["proposal", "Proposta"],
  ["closing", "Fechamento"],
  ["order", "Ordem de Serviço"],
  ["manual", "Outras Etapas Manuais"],
];
export function taskMacroStage(task: {
  source_key?: string | null;
  source_status?: string | null;
  order_id?: string | number | null;
  processes?: { kind: string;closing?:boolean }[];
}): string {
  const source = task.source_key || "";
  const kinds = new Set(task.processes?.map(process => process.kind));
  if(source.startsWith("manual:order-report-task:")&&!kinds.has("opportunity")&&!kinds.has("proposal"))return "manual";
  // Commercial tasks with multiple OSs have no single order_id; their live stage
  // is the consolidated OS stage written by refresh_commercial_task.
  if ((task.order_id&&!source.startsWith("manual:order-report-task:")) || kinds.has("operation") || kinds.has("order") ||
      source.startsWith("manual:schedule-operation:") ||
      (/^OS \d+:/.test(task.source_status || "") && kinds.has("opportunity"))) return "order";
  if(task.processes?.some(p=>p.kind==='proposal'&&p.closing))return "closing";
  if (kinds.has("proposal") || /^manual:crm-(review|price):/.test(source)) return "proposal";
  if (kinds.has("opportunity") || /^manual:crm-(opportunity|visit):/.test(source)) return "opportunity";
  if (kinds.has("visit") || /^(manual:)?visit:/.test(source)) return "visit";
  return "manual";
}

/** A multi-order process appears in every applicable flow column, once per column. */
export function taskStageColumns(task: Parameters<typeof taskMacroStage>[0] & {
  action_name?: string|null;
  process_managed?: boolean;
  order_flows?: {id:string;name:string}[];
}): [string,string][] {
 const action=reportTaskStage(task);
 if(action)return [["report:"+action.toLocaleLowerCase("pt-BR"),action]];
 const macro=taskMacroStage(task);
 if(macro!=="order")return taskMacroColumns.filter(([key])=>key===macro);
 const flows=task.order_flows?.length?task.order_flows:[{id:'unknown',name:'Status fluxo não informado'}];
 return [...new Map(flows.map(flow=>['order:'+flow.id, ['order:'+flow.id,'OS · '+flow.name] as [string,string]])).values()];
}
export function taskStageBoardColumns(tasks: Parameters<typeof taskStageColumns>[0][]): [string,string][] {
 const flows=[...new Map(tasks.flatMap(taskStageColumns).filter(([key])=>key.startsWith('order:')||key.startsWith('report:'))).entries()]
   .sort((a,b)=>a[1].localeCompare(b[1],'pt-BR',{numeric:true}));
 return [...taskMacroColumns.filter(([key])=>key!=='order'&&key!=='manual'),...flows,['manual','Outras Etapas Manuais']];
}
