import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('opportunity opens over current module and refreshes without activating task card',async()=>{
 const code=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Link from './components/task-process-link';createRoot(document.getElementById('root')).render(<div onClick={()=>window.cardOpened=true}><Link href="/crm?opportunity=o" title="OP-1" onChanged={()=>window.changed=(window.changed||0)+1}/></div>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outfile:'app.js',jsx:'automatic',plugins:[{name:'dialog-boundary',setup(b){
 b.onResolve({filter:/^next\/dynamic$|^\.\/crm$/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='next/dynamic'?`import React from 'react';export default loader=>{const C=React.lazy(()=>loader().then(defaultExport=>({default:defaultExport})));return p=><React.Suspense fallback={null}><C {...p}/></React.Suspense>}`:`import React from 'react';import{createPortal}from'react-dom';export function OpportunityDialog({initial,close,saved}){return createPortal(<div role="dialog" aria-label="Oportunidade"><span>{initial.title}</span><button onClick={()=>saved(initial)}>Salvar</button><button onClick={close}>Fechar</button></div>,document.body)}`,loader:'jsx',resolveDir:process.cwd()}));
 }}]});
 const server=createServer((req,res)=>{res.end('<div id="root"></div><script>'+code.outputFiles[0].text+'</script>')});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage();await page.route('**/api/crm?*',r=>r.fulfill({json:r.request().url().includes('catalogs')?{opportunityTypes:[]}:{id:'o',title:'OP-1'}}));
 const url='http://127.0.0.1:'+(server.address() as any).port+'/tarefas';await page.goto(url);await page.getByRole('link',{name:'Abrir processo'}).click();const dialog=page.getByRole('dialog',{name:'Oportunidade'});await expect(dialog).toBeVisible();assert.equal(page.url(),url);await dialog.getByText('Salvar',{exact:true}).click();await dialog.getByText('Fechar',{exact:true}).click();await expect(dialog).toHaveCount(0);assert.equal(await page.evaluate(()=>(window as any).changed),2);assert.equal(await page.evaluate(()=>(window as any).cardOpened),undefined);
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()))}
});
