import {test} from 'node:test';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('mobile withdrawal focuses on touch, starts blank and accepts decimal comma within reserve',async()=>{
 const compiled=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{Parts}from'./components/field-app';const data={operation:{id:'op'},materials:{complete:true,items:[{id_m8:'1',item_company:1,item_order:'10',produto_id:1,produto_nome:'Filtro',quantidade:2,unidade_nome:'UN'}]}};createRoot(document.getElementById('root')).render(<Parts data={data} busy={false} save={value=>{window.saved=value}}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',outdir:'out',loader:{'.png':'dataurl'}});
 const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${compiled.outputFiles.find(f=>f.path.endsWith('.css'))?.text||''}</style><div id="root"></div><script>${compiled.outputFiles.find(f=>f.path.endsWith('.js'))!.text}</script>`);});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 const input=page.getByRole('textbox',{name:'Retirado nesta operação'});await expect(input).toHaveValue('');await expect(input).toHaveAttribute('placeholder','');await expect(input).toHaveAttribute('inputmode','decimal');await input.tap();await expect(input).toBeFocused();
 await input.fill('2,5');await page.getByRole('checkbox').check();await expect(page.getByRole('button',{name:'Confirmar conferência'})).toBeDisabled();
 await input.fill('1,25');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Confirmar conferência'}).click();await expect.poll(()=>page.evaluate(()=>(window as any).saved?.items[0].withdrawn)).toBe(1.25);
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});
