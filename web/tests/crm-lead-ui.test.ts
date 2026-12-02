import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';

test('lead form opens above opportunity, omits scheduling and returns saved lead',async()=>{
 const bundle=await build({stdin:{contents:`import React,{useEffect,useRef,useState} from 'react';import{createRoot}from'react-dom/client';import Lead from './components/crm-lead-dialog';function App(){const ref=useRef(null);const [open,setOpen]=useState(false),[name,setName]=useState('');useEffect(()=>ref.current.showModal(),[]);return <dialog ref={ref} aria-label="Oportunidade"><button onClick={()=>setOpen(true)}>Adicionar Lead</button><p>{name}</p>{open&&<Lead onClose={()=>setOpen(false)} onCreated={l=>{setName(l.name);setOpen(false)}}/>}</dialog>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'out',jsx:'automatic',loader:{'.css':'empty'},plugins:[{name:'mock',setup(b){b.onResolve({filter:/^\.\/(sales-customer-location|session-access|action-notice)$/},args=>({path:args.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},args=>({loader:'tsx',resolveDir:process.cwd(),contents:args.path==='./session-access'?`export const useSessionAccess=()=>({visitManager:false});`:args.path==='./sales-customer-location'?`export default p=>p.children;`:`export default p=><div role="alert">{p.children}</div>;`}));}}]});
 const browser=await chromium.launch();
 try{const page=await browser.newPage();let submitted:any;
 await page.route('**/*',route=>{if(route.request().method()==='POST'){submitted=route.request().postDataJSON();return route.fulfill({contentType:'application/json',body:JSON.stringify({id:submitted.id,name:submitted.name,owner:'seller'})});}return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});});
 await page.goto('http://localhost/crm');await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text});
 await page.getByRole('button',{name:'Adicionar Lead'}).click();const form=page.getByRole('dialog',{name:'Novo Lead',exact:true});await expect(form).toBeVisible();
 await expect(form.getByText('Agendar visita')).toHaveCount(0);await expect(form.locator('input[type="datetime-local"]')).toHaveCount(0);
 await form.getByLabel('Nome do Lead *',{exact:true}).fill('Lead de teste');await form.getByLabel('Cidade *',{exact:true}).fill('Chapecó');await form.getByRole('button',{name:'Salvar Lead',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Oportunidade',exact:true}).getByText('Lead de teste')).toBeVisible();await expect(form).toHaveCount(0);expect(submitted.action).toBe('create-lead');expect(submitted.scheduled_at).toBeUndefined();
 }finally{await browser.close();}
});
