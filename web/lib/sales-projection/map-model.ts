import type {Detail} from './model';
export const salesMapOwners:Record<string,{color:string;symbol:string}>={
 Planejamento:{color:'#eab308',symbol:'calendar'},
 Faturamento:{color:'#16834a',symbol:'receipt'},
 Almoxarifado:{color:'#64748b',symbol:'box'},
 Comercial:{color:'#2563eb',symbol:'briefcase'},
 Compras:{color:'#9333ea',symbol:'cart'},
 Outro:{color:'#475569',symbol:'help'},
};
export const salesOrderMapKey=(r:Detail)=>`${r.fields?.sourceCompany||r.company}:${r.id}`;
export const salesMapOwner=(r:Detail)=>String(r.fields?.flowOwner||'Outro');
export type SalesMapLocation={key:string;latitude:number|null;longitude:number|null;address:string;precision:string|null;reason:string};
export function salesMapGroups<T extends {row:Detail}>(items:T[]){
 const groups=new Map<string,T[]>();
 for(const item of items){const owner=salesMapOwner(item.row);groups.set(owner,[...(groups.get(owner)||[]),item]);}
 return [...groups].sort(([a],[b])=>a.localeCompare(b,'pt-BR'));
}

export function salesMapProgramming(row:Detail){
 const status=row.programming?.status||'none';
 return {status,label:row.programming?.label||(status==='none'?'Sem programação':'Status não informado')};
}
export function salesMapStatusGroups<T extends {row:Detail}>(items:T[]){
 return salesMapGroups(items).flatMap(([owner,rows])=>{
  const statuses=new Map<string,T[]>();
  for(const item of rows){const key=salesMapProgramming(item.row).status;statuses.set(key,[...(statuses.get(key)||[]),item]);}
  return [...statuses].sort(([a],[b])=>a.localeCompare(b)).map(([,group])=>[owner,group] as [string,T[]]);
 });
}
