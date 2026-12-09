import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('flow deadline saves units explicitly and preserves draft after failure',async()=>{
 const code=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {FlowDeadlineInput} from './components/schedule-flow-responsibilities';createRoot(document.getElementById('root')).render(<FlowDeadlineInput id="7" name="Planejamento"/>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outfile:'app.js',jsx:'automatic',define:{'process.env':'{}'}});
 const server=createServer((req,res)=>res.end('<div id="root"></div><script>'+code.outputFiles[0].text+'</script>'));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage();let bodies:any[]=[];let fail=false;await page.route('**/api/service-scheduling/flow-responsibilities',async r=>{bodies.push(r.request().postDataJSON());await r.fulfill(fail?{status:409,json:{error:'Conflito de versão'}}:{json:{statuses:[{id:'7',deadline_version:bodies.length}]}})});
 await page.goto('http://127.0.0.1:'+(server.address() as any).port);const input=page.getByRole('spinbutton');await input.fill('2');await page.getByRole('combobox').selectOption('business:1440');assert.equal(bodies.length,0);await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.getByRole('status')).toContainText('Salvo');assert.equal(bodies[0].minutes,2880);assert.equal(bodies[0].clock,'business');
 fail=true;await input.fill('3');await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.getByText('Conflito de versão')).toBeVisible();await expect(input).toHaveValue('3');assert.equal(bodies[1].version,1);
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});
