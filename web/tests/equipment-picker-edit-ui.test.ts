import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('equipment edits belong to option rows and never select another equipment',async()=>{
 const bundle=await build({stdin:{contents:`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Select from './components/order-search-select';function App(){const [row,setRow]=useState({id:'101',name:'Equipamento A'});return <Select label="Equipamento" editEquipment value={row.id} selectedLabel={row.name} options={[{id:'101',name:'Equipamento A'},{id:'102',name:'Equipamento B'}]} onChange={r=>{window.changes=(window.changes||0)+1;setRow(r)}}/>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',outdir:'out',loader:{'.css':'empty'},plugins:[{name:'editor',setup(b){b.onResolve({filter:/^\.\/equipment-edit-button$/},()=>({path:'editor',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`import React from 'react';import {createPortal} from 'react-dom';export function EquipmentEditDialog({id,onSaved,onClose}){return createPortal(<div role="dialog" aria-label={'Editar '+id}><input autoFocus/><button onClick={()=>onSaved({id,name:'Atualizado '+id,model:'Novo modelo',serial:'Nova série'})}>Salvar cadastro</button><button onClick={onClose}>Fechar editor</button></div>,document.body)}`}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text;
 const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<div id="root"></div><script>'+js+'</script>');});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 await expect(page.getByRole('button',{name:/Editar equipamento/})).toHaveCount(0);
 await page.getByRole('combobox').click();
 const other=page.locator('.order-choice-row').filter({has:page.getByRole('option',{name:/102.*Equipamento B/})});
 await other.getByRole('button',{name:'Editar equipamento 102'}).click();
 await expect(page.getByRole('dialog',{name:'Editar 102'})).toBeVisible();
 await page.getByRole('button',{name:'Salvar cadastro'}).click();
 assert.equal(await page.evaluate(()=>(window as any).changes||0),0);
 await expect(page.getByRole('combobox')).toHaveValue('Equipamento A');
 await page.getByRole('combobox').click();await expect(page.getByRole('option',{name:/102.*Atualizado 102/})).toBeVisible();
 await page.getByRole('button',{name:'Editar equipamento 101'}).click();await page.getByRole('button',{name:'Salvar cadastro'}).click();
 await expect(page.getByRole('combobox')).toHaveValue('Atualizado 101');
 assert.equal(await page.evaluate(()=>(window as any).changes),1);
 }finally{await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
