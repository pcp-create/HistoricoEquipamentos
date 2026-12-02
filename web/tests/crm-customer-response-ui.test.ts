import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';

test('customer must explicitly confirm terms before posting acceptance',async()=>{
 const bundle=await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import Actions from './components/proposal-customer-actions';createRoot(document.getElementById('root')).render(<Actions token={'a'.repeat(43)} accepted={false}/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outfile:'app.js',jsx:'automatic'});
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();let calls=0;
  await page.route('**/*',async route=>{
   if(route.request().method()==='POST'){calls++;const body=route.request().postDataJSON();await expect(body).toEqual({action:'accept',confirmed:true});return route.fulfill({contentType:'application/json',body:JSON.stringify({state:'accepted'})});}
   return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
  });
  await page.goto('http://crm.test/proposta/test');await page.addScriptTag({content:bundle.outputFiles[0].text});
  const accept=page.getByRole('button',{name:'1 - Confirmar aceite'});
  await expect(accept).toBeDisabled();await expect(page.getByRole('button',{name:'2 - Conversar com o Vendedor'})).toBeEnabled();
  await expect(calls).toBe(0);
  await page.getByRole('checkbox').check();await expect(accept).toBeEnabled();await accept.click();
  await expect(page.getByText('Proposta aceita. O vendedor dará andamento ao pedido.',{exact:true})).toBeVisible();await expect(calls).toBe(1);
 }finally{await browser.close();}
});
