import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
import sharp from 'sharp';
test('one-photo review fields permit replacement and remove-then-add before saving',async()=>{
 const bundle=await build({stdin:{contents:`import React,{useState}from'react';import{createRoot}from'react-dom/client';import Field from './components/review-checklist-field';import './components/service-scheduling.css';function App(){const [ids,setIds]=useState(['1']);return <div className="checklist-review-report"><Field field={{id:'photo',label:'Etiqueta',type:'photo',required:true,maxPhotos:1}} value={ids} details={{}} operationId="op" stageId="stage" onValue={setIds} onDetail={()=>{}} onUploading={()=>{}}/><output>{JSON.stringify(ids)}</output></div>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'out',jsx:'automatic'});
 const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(`<style>${bundle.outputFiles.find(f=>f.path.endsWith('.css'))!.text}</style><div id="root"></div><script>${bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text}</script>`);});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage();let fail=true,uploads=0;await page.route('**/api/service-scheduling/photos',r=>{uploads++;return r.fulfill(fail?{status:400,json:{error:'Falha de envio'}}:{json:{id:String(uploads+1)}});});await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 const file={name:'foto.png',mimeType:'image/png',buffer:await sharp({create:{width:10,height:10,channels:3,background:'#ffffff'}}).png().toBuffer()};
 await expect(page.getByRole('button',{name:'Adicionar foto: Etiqueta',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Substituir foto: Etiqueta — 1',exact:true}).click();await page.getByLabel('Selecionar fotos: Etiqueta — 1', {exact:true}).setInputFiles(file);await expect(page.getByRole('alert')).toContainText('Falha de envio');await expect(page.locator('output')).toHaveText('["1"]');
 fail=false;await page.getByRole('button',{name:'Fechar notificação'}).click();await page.getByRole('button',{name:'Substituir foto: Etiqueta — 1',exact:true}).click();await page.getByLabel('Selecionar fotos: Etiqueta — 1',{exact:true}).setInputFiles(file);await expect(page.locator('output')).toHaveText('["3"]');
 await page.getByRole('button',{name:'Remover foto 1 — Etiqueta',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Remover foto',exact:true}).click();await expect(page.locator('output')).toHaveText('[]');await page.getByRole('button',{name:'Adicionar foto: Etiqueta',exact:true}).click();await page.getByLabel('Selecionar fotos: Etiqueta',{exact:true}).setInputFiles(file);await expect(page.locator('output')).toHaveText('["4"]');assert.equal(uploads,3);
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});
