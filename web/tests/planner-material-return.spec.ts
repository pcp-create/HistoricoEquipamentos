import {test,expect} from '@playwright/test';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {blankOperation} from '../lib/service-scheduling/model';

test('planner records a partial material return from operation review and sees refreshed balances',async({page})=>{
 const op:any={id:'10000000-0000-4000-8000-000000000001',position:1,status:'awaiting_review',version:1,document:{...blankOperation(),description:'Revisão do compressor',responsible:'tech'}};
 const item:any={id_m8:'10',item_company:1,item_order:'100',produto_id:'19441',produto_nome:'FILTRO DE ÓLEO',unidade_nome:'UNIDADE',quantidade:2,movement:{delivered:0,returnedInApp:0,received:0}};
 const usage:any={item_id:'10',item_company:1,item_order:'100',withdrawn:2,used:null,version:1,allocations:[{operationId:op.id,quantity:2,gross:2,returned:0,by:'tech'}]};
 item.review_note='Item fora da lista atual de peças';
 const data:any={canEditSettings:true,email:'planner',settings:{document:{checklists:[],serviceTypes:[],calendars:[],vehicles:[]}},users:[{email:'tech',display_name:'Técnico',enabled:true}],schedule:{id:'1',company_id:1,order_id:'100'},detail:{order:{numero_sequencia:14849,cliente_nome:'Cliente',equipamento:'Compressor'},materials:[],services:[]},reviewMaterials:[item],operations:[op],usage:[usage],costs:[],events:[],fieldEvents:[],fieldSessions:[],requests:[],profit:null};
 const bundle=await build({bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',stdin:{resolveDir:process.cwd(),sourcefile:'parts-review-fixture.tsx',loader:'tsx',contents:`
   import React,{useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import OperationPartsReview from './components/operation-parts-review';
   function Fixture(){
     const [data,setData]=useState(${JSON.stringify(data)});
     const [busy,setBusy]=useState(false);
     const mutate=async(body)=>{
       window.returnRequests=(window.returnRequests||[]).concat([body]);
       setBusy(true);
       const next=structuredClone(data);
       next.usage[0].withdrawn-=body.quantity;next.usage[0].version++;
       next.usage[0].allocations[0].quantity-=body.quantity;next.usage[0].allocations[0].returned+=body.quantity;
       next.reviewMaterials[0].movement.returnedInApp+=body.quantity;next.operations[0].version++;
       setData(next);setBusy(false);return true;
     };
     return <main className="scheduling-page"><OperationPartsReview operation={data.operations[0]} data={data} busy={busy} disabled={false} mutate={mutate}/></main>;
   }
   createRoot(document.getElementById('root')).render(<Fixture/>);
 `}});
 await page.route('**/parts-review-fixture',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><style>${readFileSync('components/service-scheduling.css','utf8')}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text}</script></body></html>`}));
 await page.goto('/parts-review-fixture');
 const dialog=page.getByRole('main');
 await expect(dialog.getByText('Item fora da lista atual de peças · movimentação preservada')).toBeVisible();
 await dialog.getByRole('button',{name:'Devolver FILTRO DE ÓLEO',exact:true}).click();
 const editor=dialog.getByRole('group',{name:'Registrar devolução de peça'});
 await expect(editor).toContainText('Disponível para devolução nesta operação: 2 UNIDADE');
 await editor.getByLabel('Quantidade desta devolução').fill('3');
 await editor.getByRole('button',{name:'Registrar devolução',exact:true}).click();
 await expect(editor.getByRole('alert')).toContainText('até 2');expect(await page.evaluate(()=>(window as any).returnRequests||[])).toEqual([]);
 await editor.getByLabel('Quantidade desta devolução').fill('0,5');
 await editor.getByRole('button',{name:'Registrar devolução',exact:true}).click();
 await expect(editor).toBeHidden();
 expect(await page.evaluate(()=>(window as any).returnRequests)).toEqual([{action:'material_return',operationId:op.id,version:1,itemId:'10',item_company:1,item_order:'100',usageVersion:1,quantity:0.5}]);
 const row=dialog.getByRole('row').filter({hasText:'19441 · FILTRO DE ÓLEO'});
 await expect(row.locator('td').nth(3)).toHaveText('2');
 await expect(row.locator('td').nth(5)).toHaveText('0,5');
 await dialog.getByRole('button',{name:'Devolver FILTRO DE ÓLEO',exact:true}).click();
 await expect(dialog.getByRole('group',{name:'Registrar devolução de peça'})).toContainText('Disponível para devolução nesta operação: 1,5 UNIDADE');
});
