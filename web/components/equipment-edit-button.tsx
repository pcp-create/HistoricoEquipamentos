'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Pencil,Save,X} from 'lucide-react';
import {equipmentEditFields} from '@/lib/equipment/edit-model';
import {clearApiCache} from '@/lib/client-api-cache';
import ActionNotice from './action-notice';
import './equipment-edit.css';
export type EditedEquipment={id:string;name:string;model:string;serial:string};
export default function EquipmentEditButton({id,disabled=false,onSaved,compact=false}:{id?:string;disabled?:boolean;compact?:boolean;onSaved?:(equipment:EditedEquipment)=>void}){
 const [open,setOpen]=useState(false);
 if(!id||!/^\d+$/.test(id))return null;
 return <><button type="button" className="equipment-edit-trigger" title="Editar equipamento" aria-label="Editar equipamento" disabled={disabled} onClick={e=>{e.preventDefault();e.stopPropagation();setOpen(true);}}><Pencil size={16}/>{!compact&&<span>Editar equipamento</span>}</button>{open&&<EquipmentEditDialog id={id} onClose={()=>setOpen(false)} onSaved={equipment=>{onSaved?.(equipment);setOpen(false);}}/>}</>;
}
export function EquipmentEditDialog({id,onClose,onSaved}:{id:string;onClose:()=>void;onSaved:(equipment:EditedEquipment)=>void}){
 const dialog=useRef<HTMLDialogElement>(null),saving=useRef(false);
 const [ownership,setOwnership]=useState('unknown');
 const [data,setData]=useState<any>(null),[values,setValues]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const d=dialog.current!,controller=new AbortController();d.showModal();const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
 fetch('/api/equipment-edit?id='+encodeURIComponent(id),{cache:'no-store',signal:controller.signal}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error);setData(b);setValues(b.values);setOwnership(b.ownership||'unknown');}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
 return()=>{controller.abort();d.close();document.body.style.overflow=overflow;};},[id]);
 const dirty=!!data&&(ownership!==(data.ownership||'unknown')||equipmentEditFields.some(f=>values[f.key]!==data.values[f.key]));
 function close(){if(saving.current)return;if(dirty&&!window.confirm('Descartar as alterações do equipamento?'))return;onClose();}
 async function save(){if(saving.current||!data||!dirty)return;saving.current=true;setBusy(true);setError('');
 try{const changes=Object.fromEntries(equipmentEditFields.filter(f=>values[f.key]!==data.values[f.key]).map(f=>[f.key,values[f.key]]));const r=await fetch('/api/equipment-edit',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,version:data.version,changes,...(ownership!==(data.ownership||'unknown')?{ownership}:{})})});const result=await r.json();if(!r.ok)throw Error(result.error);clearApiCache();window.dispatchEvent(new CustomEvent('equipment-updated',{detail:result.equipment}));window.dispatchEvent(new Event('equipment-created'));onSaved(result.equipment);}
 catch(e){setError((e as Error).message);}finally{saving.current=false;setBusy(false);}}
 function change(key:string,value:string){setValues(current=>{const next={...current,[key]:value};if(['modeloGerador','numeroSerieGerador'].includes(key)&&current[key]&&current.nome?.includes(current[key]))next.nome=current.nome.replace(current[key],value);return next;});}
 return createPortal(<dialog ref={dialog} className="equipment-edit-dialog" aria-label="Editar equipamento" onCancel={e=>{e.preventDefault();e.stopPropagation();close();}} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}} onClick={e=>e.stopPropagation()}>
 <header><div><small>EQUIPAMENTO · {id}</small><h2>Editar equipamento</h2><p>Atualize o cadastro e a classificação de controle do equipamento.</p></div><button type="button" aria-label="Fechar edição do equipamento" disabled={busy} onClick={close}><X size={20}/></button></header>
 {!data&&!error&&<p role="status">Carregando cadastro…</p>}
 <form onSubmit={e=>{e.preventDefault();e.stopPropagation();void save();}}>{!!data?.unavailableFields?.length&&<p className="equipment-edit-hint">Alguns dados técnicos não são retornados pelo M8. Nos campos indicados, preencha somente se desejar substituir o valor cadastrado.</p>}{data&&<fieldset disabled={busy}><label className="equipment-edit-wide">Classificação do equipamento<select aria-label="Classificação do equipamento" value={ownership} onChange={e=>setOwnership(e.target.value)}>{ownership==='unknown'&&<option value="unknown" disabled>Não informada</option>}<option value="own">Equipamento próprio / frota própria</option><option value="customer">Equipamento de cliente</option></select><small>Define os controles de frota própria ou de cliente neste sistema. Os dados técnicos abaixo são atualizados no M8.</small></label>{equipmentEditFields.map(field=><label key={field.key} className={'multiline' in field?'equipment-edit-wide':undefined}>{field.label}{'required' in field?' *':''}{'multiline' in field?<textarea placeholder={data.unavailableFields?.includes(field.key)?"Valor atual não disponível":undefined} rows={4} maxLength={field.max} value={values[field.key]||''} onChange={e=>change(field.key,e.target.value)}/>:<input placeholder={data.unavailableFields?.includes(field.key)?"Valor atual não disponível":undefined} required={'required' in field} maxLength={field.max} value={values[field.key]||''} onChange={e=>change(field.key,e.target.value)}/>}</label>)}</fieldset>}
 {error&&<ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>}
 <footer><button type="button" disabled={busy} onClick={close}>Cancelar</button><button type="submit" disabled={busy||!dirty} className="equipment-edit-save"><Save size={17}/>{busy?'Salvando…':'Salvar equipamento'}</button></footer></form>
 </dialog>,document.body);
}
