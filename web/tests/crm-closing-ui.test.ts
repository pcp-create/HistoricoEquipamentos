import {test} from 'node:test';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('closing editor has five stages and confirms existing OS without conversion',async()=>{
 const id='10000000-0000-4000-8000-000000000001';
 const bundle=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Proposal from './components/crm-proposal';createRoot(document.getElementById('root')).render(<Proposal id="${id}"/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',outdir:'out',define:{'process.env':'{}'},loader:{'.css':'empty'},plugins:[{name:'editor-shell',setup(b){
 b.onResolve({filter:/^(next\/link|\.\/new-service-order|\.\/order-detail-link)$/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({loader:'tsx',resolveDir:process.cwd(),contents:a.path==='./new-service-order'?`import React from 'react';export default ({proposal:p,returnTo})=><main className="new-os"><a href={returnTo}>Voltar</a><h1>{p.title}</h1>{p.opportunityLink}{p.headerActions}{p.stageActions}{p.tools(null)}{p.activityTools}</main>`:`import React from 'react';export default p=><a href={p.href||'/os'}>{p.children}</a>`}));
 }}]});
 let state:any={id,number:1,proposal_code:'MAN0001',version:1,status:'pending',title:'Atendimento',type_id:2,opportunity_type_id:1,opportunity_id:id,customer_name:'Cliente',document:{company:'1',type:'2',payment:'1',items:[]},names:{customer:'Cliente',equipment:'Compressor'},links:[],workflow:{state:'sent',revision:1},closing:{order_id:'15683',company_id:1,task_id:'3272',state:'draft'}};
 const calls:any[]=[];
 const server=createServer(async(req,res)=>{
  if(req.url?.startsWith('/api/')){res.setHeader('Content-Type','application/json');
   if(req.method==='POST'){let body='';for await(const part of req)body+=part;const b=JSON.parse(body);calls.push(b);if(b.action==='finalize-closing'){state={...state,status:'won',version:2,closing:{...state.closing,state:'complete'}};res.end('{"complete":true}');}else res.end('{"items":[],"approved":true}');return;}
   if(req.url.includes('catalogs'))res.end(JSON.stringify({proposalTypes:[{id:2,code:'MCA',name:'Manutenção Corretiva Avulsa',opportunity_type_id:1,order_types:['2'],active:true}],orderTypes:[{id:'2',name:'MCA',active:true}]}));
   else if(req.url.includes('proposal='))res.end(JSON.stringify(state));
   else res.end(JSON.stringify({registries:[{kind:'payment-terms',id:'1',name:'À vista'}],users:[]}));return;
  }
  res.end(`<style>${readFileSync('components/crm.css','utf8')}</style><div id="root"></div><script>${bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text}</script>`);
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 await expect(page.getByRole('heading',{name:'Fechamento comercial MAN0001 · Rev.1'})).toBeVisible();
 const stages=page.getByRole('navigation',{name:'Alterar etapa do fechamento'});await expect(stages.getByRole('button')).toHaveCount(5);
 for(const label of ['Em fechamento','Em Revisão','Aguardando Envio de fechamento','Enviado ao Cliente','Fechamento Aprovado'])await expect(stages.getByRole('button',{name:label,exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Tarefa · TAR-3272'}).first()).toHaveAttribute('href','/tarefas?task=3272');
 await expect(page.getByText('Oportunidade',{exact:true})).toHaveCount(0);await expect(page.getByLabel('Status do fechamento')).toHaveValue('Enviado ao Cliente');
 await page.getByRole('button',{name:'Fechamento Aprovado',exact:true}).click();await expect(page.getByRole('heading',{name:'Confirmar faturamento'})).toBeVisible();
 await page.getByRole('switch',{name:'Confirmo a condição de pagamento acordada com o cliente'}).click();await page.getByLabel('Nome de quem aprovou o pedido').fill('Cliente');
 await page.getByRole('button',{name:'Confirmar e liberar para faturamento'}).click();await expect(page.getByText('Fechamento concluído. A OS foi liberada para faturamento.')).toBeVisible();
 state={...state,closing:null,opportunity_number:244,opportunity_task_id:'5502',status:'pending'};
 await page.reload();
 await expect(page.getByRole('link',{name:'Oportunidade OP-244'})).toBeVisible();
 await expect(page.getByRole('link',{name:'Tarefa · TAR-5502'})).toHaveAttribute('href','/tarefas?task=5502');
 expect(calls.filter(c=>c.action==='finalize-closing')).toHaveLength(1);expect(calls.some(c=>['convert','advance','retry'].includes(c.action))).toBe(false);expect(errors).toEqual([]);
 await page.screenshot({path:'/tmp/crm-closing-editor.png'});
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});

test('manual closing selects customer and equipment before creating a new OS',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Create from './components/crm-closing-create';createRoot(document.getElementById('root')).render(<Create onClose={()=>{}}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',outdir:'out',define:{'process.env':'{}'},loader:{'.css':'empty'},plugins:[{name:'navigation',setup(b){
 b.onResolve({filter:/^next\/(navigation|link)$/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({loader:'tsx',resolveDir:process.cwd(),contents:a.path==='next/navigation'?`export const useRouter=()=>({push:path=>window.createdPath=path});export const useSearchParams=()=>new URLSearchParams();`:`import React from 'react';export default p=><a href={p.href}>{p.children}</a>`}));
 }}]});
 const server=createServer(async(req,res)=>{
  if(req.url?.startsWith('/api/')){res.setHeader('Content-Type','application/json');
   if(req.url.includes('lookup=customers'))res.end(JSON.stringify({rows:[{id:'99',name:'Cliente de teste'}]}));
   else if(req.url.includes('opportunityEquipment'))res.end(JSON.stringify({rows:[{id:'555',name:'Compressor'}]}));
   else res.end('{}');return;
  }
  res.end(`<style>${readFileSync('components/crm.css','utf8')}${readFileSync('components/order-search-select.css','utf8')}</style><div id="root"></div><script>${bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text}</script>`);
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage();await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 const companySelect=page.getByLabel('Empresa *');
 await expect(companySelect.locator('option')).toHaveCount(4);
 await expect(companySelect.locator('option',{hasText:'Criciúma'})).toHaveCount(1);
 await expect(companySelect.locator('option[value="29164"]')).toHaveText('Criciúma Filial');
 await expect(companySelect.locator('option[value="27404"]')).toHaveCount(0);
 await expect(page.getByRole('combobox',{name:'Ordem de Serviço existente'})).toHaveCount(0);
 await page.getByRole('combobox',{name:'Cliente *'}).fill('Cliente');
 await page.getByRole('option',{name:/Cliente de teste/}).click();
 await page.setViewportSize({width:950,height:500});
 await page.getByRole('combobox',{name:'Equipamento *'}).fill('Compressor');
 await expect(page.getByRole('option',{name:/Compressor/})).toBeVisible();
 const placement=await page.evaluate(()=>{const input=document.querySelector<HTMLInputElement>('input[aria-label="Equipamento *"]')!;const menu=input.closest('.order-search-select')!.querySelector('.order-search-menu')!;const dialog=input.closest('dialog')!;return {input:input.getBoundingClientRect().top,menuTop:menu.getBoundingClientRect().top,menuBottom:menu.getBoundingClientRect().bottom,dialogTop:dialog.getBoundingClientRect().top};});
 expect(placement.menuTop).toBeGreaterThanOrEqual(placement.dialogTop);
 expect(placement.menuBottom).toBeLessThan(placement.input);
 await page.getByRole('option',{name:/Compressor/}).click();
 await page.getByRole('button',{name:'Continuar para criar OS e fechamento'}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).createdPath)).toMatch(/^\/OrdemServico\/nova\?closing=/);
 const created=new URL('http://local'+await page.evaluate(()=>(window as any).createdPath));
 expect(Object.fromEntries(created.searchParams)).toMatchObject({company:'1',customer:'99',equipment:'555'});
 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});
