'use client';
import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import dynamic from 'next/dynamic';
import {usePathname,useRouter} from 'next/navigation';
import {taskIdFromLink} from '@/lib/tasks/task-link';
import useModalScrollLock from './use-modal-scroll-lock';
const TaskDrawer=dynamic(()=>import('./tasks-dashboard').then(module=>module.TaskDrawer),{ssr:false});
export default function TaskLinkDrawer(){
 const [task,setTask]=useState<string|null>(null),path=usePathname(),router=useRouter();
 useModalScrollLock(!!task);
 useEffect(()=>setTask(null),[path]);
 useEffect(()=>{
  function open(event:MouseEvent){
   if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   const anchor=event.target instanceof Element?event.target.closest('a[href]'):null;
   if(!anchor||anchor.hasAttribute('download'))return;
   const id=taskIdFromLink(anchor.getAttribute('href')||'',window.location.href);
   if(!id)return;
   event.preventDefault();event.stopPropagation();setTask(id);
  }
  document.addEventListener('click',open,true);
  return()=>document.removeEventListener('click',open,true);
 },[]);
 return task?createPortal(<TaskDrawer key={task} id={task} onClose={()=>setTask(null)} onChanged={()=>router.refresh()}/>,document.body):null;
}
