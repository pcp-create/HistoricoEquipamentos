import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('menu hydrates inside paragraph and keeps task form outside equipment form',async()=>{
 const compiled=await build({stdin:{contents:`import React from 'react';import {hydrateRoot} from 'react-dom/client';import {renderToString} from 'react-dom/server';import Actions from './components/create-linked-task.preview';
 const app=<form id="equipment" onSubmit={e=>{e.preventDefault();window.parentSubmitted=true}}><p>OS <Actions orderId="15476" orderCompany="1"/></p></form>;
 document.getElementById('root').innerHTML=renderToString(app);hydrateRoot(document.getElementById('root'),app);`,loader:'tsx',resolveDir:process.cwd()},define:{'process.env':'{}'},bundle:true,write:false,outfile:'app.js',platform:'browser',jsx:'automatic',plugins:[{name:'isolate-menu',setup(b){
 b.onResolve({filter:/^\.\/(equipment-edit-button|action-notice|link-order|schedule-order-button|tasks-dashboard)$/},()=>({path:'stub',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default function Stub(){return null};export const EquipmentEditDialog=Stub;export const TaskDrawer=Stub;',loader:'js'}));
 }}]});
 const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(compiled.outputFiles.find(f=>f.path.endsWith('.js'))!.text)}else res.end('<div id="root"></div><script src="/app.js"></script>')});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{
 const page=await browser.newPage();const errors:string[]=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/tasks/context?*',r=>r.fulfill({json:{customer:'Cliente',equipments:[],users:[]}}));
 await page.route('**/api/tasks',r=>r.fulfill({json:{task:{id:1,redacted:true}}}));
 await page.goto(`http://127.0.0.1:${(server.address() as any).port}`);
 await page.waitForTimeout(300);assert.deepEqual(errors,[]);
 await page.getByRole('button',{name:'Ações da OS 15476'}).click();await page.getByRole('button',{name:'Criar tarefa',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Criar tarefa vinculada'});await expect(dialog).toBeVisible();
 await expect(page.locator('#equipment dialog, #equipment .linked-task-menu')).toHaveCount(0);
 await dialog.getByLabel('Título',{exact:true}).fill('Acompanhar OS');await dialog.getByRole('button',{name:'Criar tarefa',exact:true}).click();await expect(dialog).toHaveCount(0);
 assert.equal(await page.evaluate(()=>(window as any).parentSubmitted),undefined);assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()))}
});
