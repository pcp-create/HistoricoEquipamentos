import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('overdue toggle includes later pages and combines with mine in list and Kanban',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Crm from './components/crm';createRoot(document.getElementById('root')).render(<Crm/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,define:{'process.env':'{}'},outfile:'app.js',jsx:'automatic',loader:{'.css':'empty'},plugins:[{name:'fixtures',setup(b){
 b.onResolve({filter:/^next\/(navigation|link|dynamic)$/},a=>({path:a.path,namespace:'fixture'}));
 b.onResolve({filter:/^\.\/(session-access|site-header|module-header-actions)$/},a=>({path:a.path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({loader:'tsx',resolveDir:process.cwd(),contents:a.path==='next/navigation'?`const params=new URLSearchParams('tab=proposals');export const useRouter=()=>({push:()=>{},replace:()=>{}});export const useSearchParams=()=>params;export const usePathname=()=>'/crm';`:a.path==='next/link'?`export default p=><a {...p}/>;`:a.path==='next/dynamic'?`export default ()=>()=>null;`:a.path==='./session-access'?`export const useSessionAccess=()=>({modules:['crm'],visitManager:true});`:`export default ()=>null;`}));
 }}]});
 const browser=await chromium.launch();try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});const requests:string[]=[];const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const rows=Array.from({length:31},(_,i)=>({id:String(i+1),number:i+1,proposal_code:'MAN'+(i+1),title:'Proposta '+(i+1),status:'reviewed',created_at:'2026-01-01T12:00:00Z',stage_since:i===30?'2026-01-01T12:00:00Z':new Date().toISOString(),stage_limit_minutes:60,total_cents:100,opportunity_number:i+1,customer_name:'Cliente',seller_name:'Vendedor'}));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.pathname==='/api/crm'){
 if(url.searchParams.has('catalogs'))return route.fulfill({json:{opportunityTypes:[],proposalTypes:[],users:[]}});
 if(url.searchParams.has('proposalEmailSettings'))return route.fulfill({json:{}});
 requests.push(url.search);const p=Number(url.searchParams.get('page')||1);return route.fulfill({json:{rows:rows.slice((p-1)*30,p*30),total:31}});
 }return route.fulfill({contentType:'text/html',body:`<style>${readFileSync('components/crm.css','utf8')}</style><div id="root"></div>`});});
 await page.goto('http://localhost/crm');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const toggle=page.getByRole('button',{name:'Em Atraso',exact:true});await expect(toggle).toBeVisible();await toggle.click();
 await expect(toggle).toHaveAttribute('aria-pressed','true');await expect(page.getByText('Proposta 31',{exact:true})).toBeVisible();await expect(page.getByText('Proposta 1',{exact:true})).toHaveCount(0);
 expect(requests.some(r=>r.includes('page=2'))).toBe(true);
 await page.getByRole('button',{name:'Minhas propostas',exact:true}).click();await expect.poll(()=>requests.at(-1)?.includes('mine=1')).toBe(true);
 await page.getByRole('button',{name:'Kanban',exact:true}).click();await expect(page.locator('.crm-kanban-card')).toHaveCount(1);
 await toggle.click();await expect(page.locator('.crm-kanban-card')).toHaveCount(31);expect(errors).toEqual([]);
 }finally{await browser.close()}
});
