/** Legacy automatic schedules can contain a system label instead of a user email. */
export async function operationPlanner(c:any,operationId:string,candidates:(string|null|undefined)[],actor:string):Promise<string>{
 const dispatcher=(await c.query("SELECT e.actor FROM web_service_operation_events e JOIN web_user_access u ON u.email=e.actor AND u.enabled WHERE e.operation_id=$1 AND e.action='dispatch' ORDER BY e.created_at DESC,e.id DESC LIMIT 1",[operationId])).rows[0]?.actor;
 for(const email of [...candidates,dispatcher,actor]){
  if(!email)continue;
  const user=(await c.query('SELECT email FROM web_user_access WHERE lower(trim(email))=lower(trim($1)) AND enabled',[email])).rows[0];
  if(user)return user.email;
 }
 throw Error('Selecione um responsável ativo para o planejamento.');
}
