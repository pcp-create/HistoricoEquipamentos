import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';

test('task shows live stages and routes actions through CRM; unlinked proposal requires confirmation',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import TaskStageSelect from './components/task-stage-select';const linked=!location.search.includes('manual');createRoot(document.getElementById('root')).render(<TaskStageSelect task={linked?{id:'1',process_managed:true,processes:[{kind:'proposal',id:'p',title:'MAN0026',stage:'reviewed',href:'/crm/propostas/p'}]}:{id:'2',source_key:'manual:2'}} disabled={false} onChange={()=>{throw Error('Unexpected stage write')}}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',loader:{'.css':'empty'}});
 const browser=await chromium.launch({headless:true});
 try{
 const page=await browser.newPage();let writes=0;
 await page.route('**/*',route=>{const req=route.request();if(req.method()==='POST')writes++;if(req.url().includes('/api/task-stages'))return route.fulfill({json:{stages:[{id:'proposal',name:'Proposta',job_title:'Comercial',sort_order:1}]}});return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});});
 await page.goto('http://localhost/tarefas');await page.addScriptTag({content:bundle.outputFiles[0].text});
 await expect(page.getByText('Aguardando envio',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Continuar MAN0026'}).selectOption('Confirmar Pedido de Venda');
 await expect(page).toHaveURL('http://localhost/crm/propostas/p');expect(writes).toBe(0);
 await page.goto('http://localhost/tarefas?manual=1');await page.addScriptTag({content:bundle.outputFiles[0].text});
 page.once('dialog',dialog=>{expect(dialog.message()).toContain('necessário uma oportunidade');void dialog.dismiss();});
 await page.getByRole('combobox',{name:'Etapa da tarefa'}).selectOption('proposal');await expect(page).toHaveURL('http://localhost/tarefas?manual=1');
 page.once('dialog',dialog=>void dialog.accept());
 await page.getByRole('button',{name:'Proposta · continuar no CRM'}).click();await expect(page).toHaveURL('http://localhost/crm?tab=opportunities&taskOpportunity=2');expect(writes).toBe(0);
 }finally{await browser.close();}
});
