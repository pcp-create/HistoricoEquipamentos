import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';
test('map separates owners at identical coordinates, opens OS details and reports unmapped orders',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Map from './components/sales-orders-map';const rows=['Planejamento','Compras','Comercial'].map((owner,i)=>({id:String(i+1),company:1,kind:'salesPending',name:'Cliente '+(i+1),date:'2026-12-10',amount:100,workshop:i===0?{name:'Oficina Rio do Sul',label:'Em manutenção'}:undefined,fields:{flowOwner:owner,expected:'2026-12-10',orderType:'MPA - Manutenção Preventiva Avulsa',serviceType:'Lubrificado preventiva 2.000 horas'}}));createRoot(document.getElementById('root')).render(<Map period="2026-12" rows={rows}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',outdir:'out',loader:{'.css':'empty'},plugins:[{name:'details',setup(b){b.onResolve({filter:/^\.\/order-detail-link$/},()=>({path:'details',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`import React from 'react';export default p=><button onClick={()=>window.opened=p.id}>{p.children}</button>`}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text;
 const css=readFileSync('node_modules/leaflet/dist/leaflet.css','utf8')+readFileSync('components/sales-orders-map.css','utf8');
 let failFirst=true;
 const server=createServer((req,res)=>{if(req.url?.startsWith('/api/')){if(failFirst){failFirst=false;res.statusCode=500;res.end('Internal Server Error');return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({locations:[1,2].map(id=>({key:'1:'+id,latitude:-27,longitude:-49,address:'Rua de teste',precision:'address'}))}));return;}res.setHeader('Content-Type','text/html');res.end('<style>'+css+'</style><div id="root"></div><script>'+js+'</script>');});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:1200,height:900}}),errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://tile.openstreetmap.org/**',r=>r.abort());
 await page.goto('http://127.0.0.1:'+(server.address() as any).port);
 await expect(page.getByRole('alert')).toContainText('Não foi possível carregar as localizações.');
 await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
 await expect(page.getByText('2 de 3 OSs no mapa',{exact:false})).toBeVisible();
 const plan=page.getByRole('button',{name:'Planejamento · 1 OS · 1 com equipamento em oficina',exact:true}),buy=page.getByRole('button',{name:'Compras · 1 OS',exact:true});
 await expect(plan).toBeVisible();await expect(buy).toBeVisible();
 await expect(plan).toHaveCSS('width','36px');
 const a=await plan.boundingBox(),b=await buy.boundingBox();assert.ok(a&&b&&Math.abs(a.x-b.x)>=36);
 await expect(plan.locator(':scope > svg')).toHaveCount(1);
 for(let i=0;i<4;i++){await page.getByRole('button',{name:'Zoom out',exact:true}).click();await page.waitForTimeout(300);}
 await expect(plan.locator(':scope > svg')).toHaveCount(0);
 await expect(plan).toHaveCSS('width','26px');
 await expect(plan.locator('.sales-map-workshop-badge')).toBeVisible();
 await expect(buy.locator('.sales-map-workshop-badge')).toHaveCount(0);
 for(let i=0;i<4;i++){await page.getByRole('button',{name:'Zoom in',exact:true}).click();await page.waitForTimeout(300);}
 await expect(plan.locator(':scope > svg')).toHaveCount(1);
 await expect(plan).toHaveCSS('width','36px');
 await plan.click();await expect(page.getByRole('button',{name:'OS-1',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'OS-1',exact:true}).click();assert.equal(await page.evaluate(()=>(window as any).opened),'1');
 await expect(page.getByText('Equipamento em oficina · Oficina Rio do Sul · Em manutenção',{exact:true})).toBeVisible();
 await expect(page.getByRole('complementary',{name:'OSs selecionadas no mapa'}).getByText('MPA - Manutenção Preventiva Avulsa',{exact:true})).toBeVisible();
 await expect(page.getByRole('complementary',{name:'OSs selecionadas no mapa'}).getByText('Lubrificado preventiva 2.000 horas',{exact:true})).toBeVisible();
 await buy.click();await expect(page.getByRole('button',{name:'OS-2',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'OS-1',exact:true})).toHaveCount(0);
 await page.getByText('OSs sem localização (1)',{exact:true}).click();await expect(page.getByRole('button',{name:'OS-3',exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});await expect(buy).toBeVisible();await expect(plan).toBeVisible();
 const bounds=await page.locator('.sales-map-canvas').boundingBox(),pin=await plan.boundingBox();assert.ok(bounds&&pin&&pin.x>=bounds.x&&pin.x+pin.width<=bounds.x+bounds.width);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
 await page.screenshot({path:'/tmp/sales-map-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
