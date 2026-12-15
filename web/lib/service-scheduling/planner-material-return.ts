import 'server-only';
import type {PoolClient} from 'pg';
import {materialBalance,materialQuantity} from './material-balance';

export class MaterialReturnInputError extends Error {}
export class MaterialReturnConflict extends Error {}

/** The caller holds the planning lock and has checked access and operation version. */
export async function plannerMaterialReturn(c:Pick<PoolClient,'query'>,schedule:any,operation:any,input:any,email:string) {
  const identifier=(value:any)=>{
    if(!/^\d{1,18}$/.test(String(value??'')))throw new MaterialReturnInputError('Identificador do item inválido.');
    return String(value);
  };
  const company=identifier(input.item_company??schedule.company_id),order=identifier(input.item_order??schedule.order_id),itemId=identifier(input.itemId);
  const quantity=input.quantity;
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<=0||quantity>1e9||Math.abs(quantity-materialQuantity(quantity))>1e-9)
    throw new MaterialReturnInputError('Informe uma quantidade maior que zero, com até três casas decimais.');
  if(['cancelled','completed'].includes(operation.status))throw new MaterialReturnInputError('Esta operação não permite devoluções.');
  if(company!==String(schedule.company_id)||order!==String(schedule.order_id)){
    const linked=(await c.query('SELECT 1 FROM web_order_links WHERE company_id=$1 AND order_id=$2 AND linked_company_id=$3 AND linked_order_id=$4 FOR SHARE',[schedule.company_id,schedule.order_id,company,order])).rows.length;
    if(!linked)throw new MaterialReturnInputError('O item não pertence à OS nem à OS vinculada.');
  }
  await c.query('SELECT pg_advisory_xact_lock(829201,0)');
  const item=(await c.query('SELECT * FROM m8_os_produtos WHERE company_id=$1 AND ordem_servico_id=$2 AND id_m8=$3',[company,order,itemId])).rows[0];
  if(!item||item.esta_excluido===true)throw new MaterialReturnInputError('Item não disponível nesta OS.');
  const usage=(await c.query('SELECT * FROM web_service_item_usage WHERE schedule_id=$1 AND item_company=$2 AND item_order=$3 AND item_id=$4 FOR UPDATE',[schedule.id,company,order,itemId])).rows[0];
  if(!usage||usage.version!==input.usageVersion)throw new MaterialReturnConflict('As peças foram alteradas. Atualize a página antes de registrar a devolução.');
  const balance=materialBalance({...item,usage},operation.id);
  if(quantity>balance.own)throw new MaterialReturnInputError('A devolução não pode ultrapassar o saldo retirado nesta operação.');
  const total=materialQuantity(balance.total-quantity);
  if(total<Number(usage.used||0))throw new MaterialReturnInputError('Não é possível devolver uma quantidade já utilizada. Confira a utilização na OS.');
  const allocations=balance.withdrawals.map(row=>row.operationId!==operation.id?row:{...row,
    quantity:materialQuantity(balance.own-quantity),gross:balance.ownGross,returned:materialQuantity(balance.ownReturned+quantity)});
  const updated=(await c.query(`UPDATE web_service_item_usage SET withdrawn=$5,allocations=$6::jsonb,updated_by=$7,updated_at=now(),version=version+1
    WHERE schedule_id=$1 AND item_company=$2 AND item_order=$3 AND item_id=$4 RETURNING *`,[schedule.id,company,order,itemId,total,JSON.stringify(allocations),email])).rows[0];
  const result=(await c.query('UPDATE web_service_operations SET version=version+1,updated_at=now(),updated_by=$2 WHERE id=$1 RETURNING *',[operation.id,email])).rows[0];
  const description=`Devolução registrada pelo planejamento: ${quantity.toLocaleString('pt-BR')} ${item.unidade_nome||''} de ${item.produto_nome||item.produto_id||itemId}.`;
  await c.query("INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,'material_return',$2,$3)",[operation.id,email,description]);
  await c.query("INSERT INTO web_access_events(event,email,actor,details) VALUES('service_operation_material_return',$1,$1,$2::jsonb)",[email,JSON.stringify({scheduleId:String(schedule.id),operationId:operation.id,item_company:company,item_order:order,itemId,quantity,before:usage,after:updated})]);
  return {operation:result,item:updated};
}
