export class EquipmentEditError extends Error {constructor(message:string,readonly status=400){super(message);}}
export const equipmentEditFields = [
 {key:'nome',label:'Nome / descrição',max:200,required:true},
 {key:'apelido',label:'Apelido',max:200},
 {key:'modeloGerador',label:'Modelo',max:100},
 {key:'numeroSerieGerador',label:'Número de série',max:100},
 {key:'codigoIdentificacaoInterno',label:'ID Interno',max:100,productField:true},
 {key:'referenciaFabricante',label:'Referência do fabricante',max:100},
 {key:'potencia',label:'Potência',max:100},
 {key:'tensao',label:'Tensão',max:100},
 {key:'capacidadeNominal',label:'Capacidade nominal',max:100},
 {key:'produtoAltura',label:'Altura (m)',max:20,numeric:true,productDimension:true},
 {key:'produtoLargura',label:'Largura (m)',max:20,numeric:true,productDimension:true},
 {key:'produtoComprimento',label:'Comprimento (m)',max:20,numeric:true,productDimension:true},
 {key:'pesoBruto',label:'Peso bruto (kg)',max:20,numeric:true},
 {key:'informacoesComplementares',label:'Informações complementares',max:4000,multiline:true},
] as const;
export function equipmentEditId(id:unknown){if(!/^\d+$/.test(String(id))||Number(id)<=0||Number(id)>2147483647)throw new EquipmentEditError('Equipamento inválido.');return String(Number(id));}
export function equipmentEditChanges(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new EquipmentEditError('Dados inválidos.');
 const changes:Record<string,string>={};
 for(const [key,value] of Object.entries(raw)){
  const field=equipmentEditFields.find(f=>f.key===key);
  if(!field||typeof value!=='string'||value.trim().length>field.max||('required' in field&&field.required&&!value.trim()))throw new EquipmentEditError(`Confira o campo ${field?.label||key}.`);
  if('numeric' in field && (!/^\d+(?:[.,]\d{1,3})?$/.test(value.trim()) || Number(value.replace(',','.'))<=0 || Number(value.replace(',','.'))>1e9))throw new EquipmentEditError(`Informe ${field.label} com um valor maior que zero e até três casas decimais.`);
  changes[key]='numeric' in field ? String(Number(value.replace(',','.'))) : value.trim();
 }
 if(!Object.keys(changes).length)throw new EquipmentEditError('Nenhuma alteração informada.');
 return changes;
}

export function equipmentOwnership(payload:Record<string,any>,settings:Record<string,any>={}){
 const explicit=String(payload.familiaId)==='3'?settings.fleetOwnership||settings.ownership:settings.ownership;
 if(explicit==='own'||explicit==='customer')return explicit;
 if(String(payload.grupoEstoqueId)==='97')return 'customer';
 if(String(payload.familiaId)==='3'||String(payload.grupoEstoqueId)==='96')return 'own';
 return 'unknown';
}
export function equipmentCustomerChange(raw:any){
 if(!raw||typeof raw!=='object'||!/^m8:[1-9][0-9]*$/.test(raw.to)||Number(raw.to.slice(3))>2147483647||!/^m8:[1-9][0-9]*$/.test(raw.from)||raw.from===raw.to)throw new EquipmentEditError('Selecione o cliente atual e um novo cliente cadastrado no M8.');
 if(typeof raw.reason!=='string'||!raw.reason.trim()||raw.reason.trim().length>2000)throw new EquipmentEditError('Informe o motivo da mudança de cliente (até 2.000 caracteres).');
 return {from:raw.from as string,to:raw.to as string,reason:raw.reason.trim()};
}
