"use client";
import {useRef,useState,useEffect} from 'react';
import {Camera,ImagePlus,Images,ChevronDown,Plus} from 'lucide-react';
import './report-photo-picker.css';
export default function ReportPhotoPicker({label,disabled=false,multiple=true,requiredMissing=false,variant='button',triggerLabel,onSelect}:{label:string;disabled?:boolean;multiple?:boolean;requiredMissing?:boolean;variant?:'button'|'card';triggerLabel?:string;onSelect:(files:File[])=>void}){
 const camera=useRef<HTMLInputElement>(null),gallery=useRef<HTMLInputElement>(null);
 const trigger=useRef<HTMLButtonElement>(null),scroll=useRef<{element:HTMLDialogElement;top:number}|null>(null);
 const [open,setOpen]=useState(false);
 const choices=useRef<HTMLDivElement>(null);
 function close(){choices.current?.hidePopover();setOpen(false);}
 function toggle(){
  const box=choices.current,button=trigger.current;if(!box||!button)return;
  if(box.matches(':popover-open')){close();return;}
  box.showPopover();
  const anchor=button.getBoundingClientRect(),menu=box.getBoundingClientRect();
  const view=window.visualViewport;
  const left=view?.offsetLeft||0,top=view?.offsetTop||0,width=view?.width||window.innerWidth,height=view?.height||window.innerHeight;
  box.style.left=Math.max(left+8,Math.min(anchor.left,left+width-menu.width-8))+'px';
  box.style.top=Math.max(top+8,Math.min(anchor.bottom+6+menu.height<=top+height-8?anchor.bottom+6:anchor.top-menu.height-6,top+height-menu.height-8))+'px';
 }
 useEffect(()=>{if(disabled)close();},[disabled]);
 function launch(input:HTMLInputElement|null){
  window.dispatchEvent(new Event("rj-report-persist"));
  const element=trigger.current?.closest('dialog');
  scroll.current=element?{element,top:element.scrollTop}:null;
  close();input?.click();
 }
 function restore(){trigger.current?.focus({preventScroll:true});if(scroll.current)scroll.current.element.scrollTop=scroll.current.top;}
 function cancel(event:Event){event.stopPropagation();close();restore();}
 useEffect(()=>{
  const inputs=[camera.current,gallery.current];
  for(const input of inputs)input?.addEventListener('cancel',cancel);
  return()=>{for(const input of inputs)input?.removeEventListener('cancel',cancel)};
 },[]);
 function select(event:React.ChangeEvent<HTMLInputElement>){const files=Array.from(event.target.files||[]);event.target.value='';close();restore();if(files.length)onSelect(files);}
 return <div className={"report-photo-picker"+(variant==='card'?" report-photo-card":"")} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close();trigger.current?.focus({preventScroll:true});}}}>
 <button className={"report-photo-add"+(requiredMissing?" report-photo-required":"")} title={requiredMissing?"Foto obrigatória pendente":undefined} ref={trigger} type="button" disabled={disabled} aria-label={triggerLabel?triggerLabel+': '+label:((variant==='card'?'Adicionar foto: ':'Adicionar fotos: ')+label)} aria-expanded={open&&!disabled} onClick={toggle}>{variant==='card'?<><Plus size={22} aria-hidden="true"/><span>Adicionar foto</span></>:<><ImagePlus size={19}/><span>{triggerLabel||'Adicionar fotos'}</span><ChevronDown size={16}/></>}</button>
 <div ref={choices} popover="auto" className="report-photo-choices" onToggle={e=>setOpen(e.newState==='open')}><button type="button" onClick={()=>launch(camera.current)}><Camera size={20}/><span>Tirar foto<small>Usar a câmera</small></span></button><button type="button" onClick={()=>launch(gallery.current)}><Images size={20}/><span>Escolher da galeria<small>{multiple?'Selecionar uma ou mais fotos':'Selecionar uma imagem'}</small></span></button></div>
 <input className="report-photo-native" ref={gallery} tabIndex={-1} type="file" aria-label={'Selecionar fotos: '+label} accept="image/jpeg,image/png,image/webp" multiple={multiple} disabled={disabled} onChange={select}/>
 <input className="report-photo-native" ref={camera} tabIndex={-1} type="file" aria-label={'Tirar foto: '+label} accept="image/*" capture="environment" disabled={disabled} onChange={select}/>
 </div>;
}
