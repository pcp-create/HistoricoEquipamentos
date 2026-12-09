"use client";
import TerritoryColumnFilter from "./territory-column-filter";
import "./territory-sheet.css";
export default function TaskMultiFilter({label,options,selected,onChange,onSort}:{label:string;options:{id:string;name:string}[];selected?:string[];onChange:(values:string[]|undefined)=>void;onSort:(direction:number)=>void}){
 const names=options.map(option=>({id:option.id,name:options.filter(other=>other.name===option.name).length>1?option.name+" ("+option.id+")":option.name}));
 return <div className="task-multi-filter"><span>{label}</span><TerritoryColumnFilter label={label} values={names.map(option=>option.name)} selected={selected?.map(id=>names.find(option=>option.id===id)?.name||id)} onOpen={()=>{}} onSort={onSort} onApply={values=>onChange(values===undefined?undefined:names.filter(option=>values.includes(option.name)).map(option=>option.id))} triggerText={selected===undefined?"Todos":selected.length===1?names.find(option=>option.id===selected[0])?.name||"1 selecionado":selected.length+" selecionados"}/></div>;
}
