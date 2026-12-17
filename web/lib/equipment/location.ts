export const fleetLocations = [
  'RJ Compressores',
  'Serrana Compressores',
  'Criciúma Compressores',
  'Oeste Compressores',
] as const;

export type FleetLocation = typeof fleetLocations[number];
type LocationRow = {id:number;estabelecimentoId:number;nome:string|null};
type M8Api = (path:string,body?:unknown,method?:'POST'|'PATCH'|'PUT'|'DELETE')=>Promise<any>;

export function fleetLocation(value:unknown):FleetLocation {
  if (typeof value==='string'&&fleetLocations.includes(value as FleetLocation)) return value as FleetLocation;
  throw new Error('Selecione a localização do equipamento de frota interna.');
}

export async function productLocations(api:M8Api,productId:string):Promise<LocationRow[]> {
  const rows=await api(`/v1/estoque/produto/${productId}/localizacao`);
  if(!Array.isArray(rows))throw new Error('O M8 não retornou as localizações do produto.');
  return rows.filter((row:any)=>Number.isSafeInteger(row?.id)&&row.id>0&&Number.isSafeInteger(row?.estabelecimentoId));
}

export function currentFleetLocation(rows:LocationRow[]):{id:number|null;name:string} {
  const row=rows.find(row=>fleetLocations.includes(row.nome as FleetLocation))||rows[0];
  return {id:row?.id||null,name:row?.nome||''};
}

export async function saveProductLocation(api:M8Api,productId:string,name:FleetLocation,rows?:LocationRow[]) {
  const existing=rows||await productLocations(api,productId);
  const current=currentFleetLocation(existing);
  if(current.name===name)return current;
  const path=`/v1/estoque/produto/${productId}/localizacao`;
  const result=current.id
    ?await api(`${path}/${current.id}`,{nome:name},'PATCH')
    :await api(path,{estabelecimentoId:1,nome:name},'POST');
  if(!Number.isSafeInteger(result?.id)||result.id<=0)throw new Error('O M8 não confirmou a localização. Reabra o equipamento antes de tentar novamente.');
  return {id:result.id,name};
}
