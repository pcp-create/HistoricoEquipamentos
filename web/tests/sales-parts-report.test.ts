import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import * as XLSX from 'xlsx';
test('sales selection, grouping and Excel status sheets',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Reports from './components/sales-reports';createRoot(document.getElementById('root')).render(<Reports disabled={false} period="2026-12" rows={[{company:1,id:'10',kind:'salesPending'},{company:1,id:'11',kind:'salesBilled'}]}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'out',define:{'process.env':'{}'},jsx:'automatic'});
 const browser=await chromium.launch();try{
 const page=await browser.newPage();await page.route('http://parts.test/',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));
 const row={scheduleId:'1',key:'1',company:1,order:'10',customer:'Cliente teste',equipment:'Compressor',orderStatus:'Pendente',programmingStatus:'Pendente',sourceOrder:'10',product:'19441',name:'Filtro de óleo',unit:'UN',quantity:5,withdrawn:0,used:0,needed:5,eligible:true,exclusion:'',collectedAt:'2026-12-08',stock:0,available:0,stockAt:'2026-12-08',purchases:[],purchasesComplete:true,purchasesAt:'2026-12-08',inconsistent:false,state:'Comprar',owner:'Compras',action:'Comprar 5 UN'};
 await page.route('**/api/sales-projection/parts-report',route=>{assert.deepEqual(route.request().postDataJSON(),{period:'2026-12',keys:['1:10']});return route.fulfill({json:{generatedAt:'2026-12-08',scope:'OSs selecionadas',rows:[row,{...row,key:'excluded',name:'Peça excluída teste',eligible:false,excluded:true,exclusion:'Item excluído',state:'Item excluído'},{...row,key:'rejected',name:'Peça rejeitada teste',eligible:false,notApproved:true,exclusion:'Item não aprovado',state:'Item não aprovado'}],groups:[{...row,orders:['10'],purchaseQuantity:2,toBuy:5,arrivals:[{order:'55',date:'2026-12-15',quantity:1},{order:'56',date:null,quantity:1}]}],coverage:[{scheduleId:'1',order:'10',company:1,status:'Pendente',programming:'Pendente',flowStatus:'51 - O.S. Aguardando Separação',customer:'Cliente teste',materials:1,complete:true}]}});});
 await page.goto('http://parts.test/');await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text});
 await page.locator('summary').click();await expect(page.getByRole('button',{name:'Relatório de comentários'})).toBeVisible();await page.getByRole('button',{name:'Relatório de peças',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Relatório de peças de vendas'})).toBeVisible();await expect(page.getByRole('cell',{name:/Necessidade de compra/})).toBeVisible();
 await expect(page.getByRole('columnheader',{name:'Previsão de chegada'})).toBeVisible();await expect(page.getByText('15/12/2026',{exact:true})).toBeVisible();await expect(page.getByText('Sem previsão',{exact:true})).toBeVisible();
 await page.getByLabel('Selecionar status do fluxo').click();await page.getByRole('checkbox',{name:'51 - O.S. Aguardando Separação',exact:true}).check();await expect(page.getByRole('cell',{name:/Necessidade de compra/})).toBeVisible();await page.getByRole('button',{name:'Todos / limpar seleção',exact:true}).click();await page.getByLabel('Selecionar status do fluxo').click();
 await page.getByLabel('Agrupar por').selectOption('order');await expect(page.getByRole('heading',{name:'OS 10 · RJ Indústria'})).toBeVisible();
 await expect(page.getByText('19441 · Peça excluída teste',{exact:true})).toHaveCount(0);
 await expect(page.getByText('19441 · Peça rejeitada teste',{exact:true})).toHaveCount(0);
 const flag=page.getByRole('switch',{name:'Mostrar itens não aprovados e excluídos'});await expect(flag).not.toBeChecked();await flag.check();
 await expect(page.getByText('19441 · Peça excluída teste',{exact:true})).toBeVisible();await expect(page.getByText('19441 · Peça rejeitada teste',{exact:true})).toBeVisible();await flag.uncheck();
 await page.getByLabel('Selecionar situações').click();await page.getByRole('checkbox',{name:'Em compra',exact:true}).check();await expect(page.getByRole('heading',{name:'OS 10 · RJ Indústria'})).toHaveCount(0);
 await page.getByRole('checkbox',{name:'Necessidade de compra',exact:true}).check();await expect(page.getByRole('heading',{name:'OS 10 · RJ Indústria'})).toBeVisible();await page.getByLabel('Selecionar situações').click();
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar Excel'}).click();const file=await pending;const book=XLSX.read(readFileSync((await file.path())!),{type:'buffer'});
 assert.equal(XLSX.utils.sheet_to_json(book.Sheets['Peças por OS']).length,1);assert.match((XLSX.utils.sheet_to_json(book.Sheets['Necessidade de compra'])[0] as any)['Previsão de chegada'],/15\/12\/2026 · OC 55/);
 assert.ok(book.SheetNames.includes('Necessidade de compra'));assert.equal((XLSX.utils.sheet_to_json(book.Sheets['Necessidade de compra'])[0] as any)['Compra sugerida'],5);
 await page.getByRole('button',{name:'Fechar',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 }finally{await browser.close();}
});
