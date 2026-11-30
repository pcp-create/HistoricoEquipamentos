import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('attendance editor requires interval when enabled and sends both preventive fields',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Editor from './components/service-order-registry-editor';const row={id:'5',name:'Preventiva',active:true,warranty_id:4,warranty_description:'3 meses',creates_maintenance_plan:false,maintenance_interval_hours:null};createRoot(document.getElementById('root')).render(<Editor kind="service-types" rows={[row]} editing={row} onSaved={()=>{}}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'out',jsx:'automatic'});
 const html=`<div id="root"></div><script>${bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text}</script>`;
 const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html);});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage();const writes:any[]=[];await page.route('**/api/registries/service-types',r=>{writes.push(r.request().postDataJSON());return r.fulfill({json:{count:1}});});await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 await page.getByLabel('Cria plano de manutenção?').selectOption('true');const input=page.getByLabel('Intervalo em horas *');await expect(input).toHaveAttribute('required','');await page.getByRole('button',{name:'Salvar alterações',exact:true}).click();assert.equal(writes.length,0);await input.fill('4000');await page.getByRole('button',{name:'Salvar alterações',exact:true}).click();await expect(page.getByRole('button',{name:'Salvar cadastro',exact:true})).toBeVisible();assert.equal(writes.length,1);assert.equal(writes[0].creates_maintenance_plan,true);assert.equal(writes[0].maintenance_interval_hours,'4000');assert.equal(writes[0].warranty_id,4);
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});
