export class EquipmentEditError extends Error {constructor(message:string,readonly status=400){super(message);}}
export const equipmentEditFields = [
 {key:'nome',label:'Nome / descrição',max:200,required:true},
 {key:'apelido',label:'Apelido',max:200},
 {key:'modeloGerador',label:'Modelo',max:100},
 {key:'numeroSerieGerador',label:'Número de série',max:100},
 {key:'referenciaFabricante',label:'Referência do fabricante',max:100},
 {key:'potencia',label:'Potência',max:100},
 {key:'tensao',label:'Tensão',max:100},
 {key:'capacidadeNominal',label:'Capacidade nominal',max:100},
 {key:'informacoesComplementares',label:'Informações complementares',max:4000,multiline:true},
] as const;
export function equipmentEditId(id:unknown){if(!/^\d+$/.test(String(id))||Number(id)<=0||Number(id)>2147483647)throw new EquipmentEditError('Equipamento inválido.');return String(Number(id));}
export function equipmentEditChanges(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new EquipmentEditError('Dados inválidos.');
 const changes:Record<string,string>={};
 for(const [key,value] of Object.entries(raw)){
  const field=equipmentEditFields.find(f=>f.key===key);
  if(!field||typeof value!=='string'||value.trim().length>field.max||('required' in field&&field.required&&!value.trim()))throw new EquipmentEditError(`Confira o campo ${field?.label||key}.`);
  changes[key]=value.trim();
 }
 if(!Object.keys(changes).length)throw new EquipmentEditError('Nenhuma alteração informada.');
 return changes;
}
