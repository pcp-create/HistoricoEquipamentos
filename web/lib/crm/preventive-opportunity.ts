import 'server-only';
import {database} from '../db';
import {CrmError,uuid,positive} from './model';
import {taskOpportunityContext} from './task-opportunity';

export async function preventiveOpportunityContext(planId:string,equipment:string,actor:string,c:any=database()){
 uuid(planId);positive(equipment);
 const plan=(await c.query('SELECT * FROM web_equipment_plans WHERE id=$1 AND equipment_id=$2 AND NOT archived',[planId,equipment])).rows[0];
 if(!plan)throw new CrmError('Plano preventivo não encontrado.');
 const tasks=(await c.query("SELECT id::text,equipment_name FROM web_tasks WHERE plan_id=$1 AND equipment_id=$2 AND status<>'completed' ORDER BY id",[planId,equipment])).rows;
 if(tasks.length>1)throw new CrmError('Há mais de uma tarefa aberta neste plano. Abra a tarefa desejada para continuar o processo.');
 if(!tasks.length)throw new CrmError('Este plano não possui tarefa preventiva aberta. Se ele estiver incluído em uma revisão maior, gere a oportunidade pelo plano que possui a tarefa ativa.');
 const context=await taskOpportunityContext(tasks[0].id,actor,c);
 if(context.opportunity_id)return context;
 return {initial:{...context.initial,title:plan.document.name,notes:[context.initial?.notes,plan.document.notes].filter(Boolean).join('\n'),commercial:{...context.initial?.commercial,equipmentId:equipment,equipmentName:tasks[0].equipment_name||'',stage:'proposal'}}};
}
