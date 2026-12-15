import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('shared selector opens editing above its parent, preserves selection, sends changed fields and recovers from ERP rejection',async()=>{
 const bundle=await build({stdin:{contents:`import React,{useRef,useEffect,useState} from 'react';import{createRoot}from'react-dom/client';import Select from './components/order-search-select';function App(){const ref=useRef(null),[row,setRow]=useState({id:'10',name:'Compressor GA10 - Série ABC12345'});useEffect(()=>ref.current.showModal(),[]);return <dialog ref={ref} aria-label="Proposta"><form onSubmit={e=>{e.preventDefault();window.parentSubmitted=true;}}><Select label="Equipamento" editEquipment value={row.id} selectedLabel={row.name} options={[row]} onChange={setRow}/><span data-testid="selected">{row.id}</span></form></dialog>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outfile:'app.js',jsx:'automatic',loader:{'.css':'empty'}});
 const browser=await chromium.launch();try{const page=await browser.newPage({viewport:{width:1000,height:850}});page.setDefaultTimeout(10000);let reject=true,submitted:any;
 await page.route('**/*',route=>{if(new URL(route.request().url()).pathname==='/api/equipment-edit'){if(route.request().method()==='PATCH'){submitted=route.request().postDataJSON();if(reject)return route.fulfill({status:400,json:{error:'M8 recusou o cadastro'}});return route.fulfill({json:{equipment:{id:'10',name:submitted.changes.nome,model:'GA20',serial:'ABC12345'}}});}return route.fulfill({json:{id:'10',version:'a'.repeat(64),ownership:'own',values:{nome:'Compressor GA10 - Série ABC12345',apelido:'',modeloGerador:'GA10',numeroSerieGerador:'ABC12345',referenciaFabricante:'',potencia:'',tensao:'',capacidadeNominal:'',informacoesComplementares:''}}});}return route.fulfill({contentType:'text/html',body:`<style>body{font-family:Arial}${readFileSync('components/equipment-edit.css','utf8')}${readFileSync('components/order-search-select.css','utf8')}</style><div id="root"></div>`});});
 await page.goto('http://localhost/crm');await page.addScriptTag({content:bundle.outputFiles[0].text});await page.getByRole('combobox',{name:'Equipamento',exact:true}).click();await page.getByRole('button',{name:'Editar equipamento 10',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Editar equipamento',exact:true});await expect(dialog.getByLabel('Modelo',{exact:true})).toHaveValue('GA10');await expect(dialog.getByRole('button',{name:'Salvar equipamento'})).toBeDisabled();await expect(dialog.getByLabel('Classificação do equipamento',{exact:true})).toHaveValue('own');await dialog.getByLabel('Classificação do equipamento',{exact:true}).selectOption('customer');await expect(dialog.getByRole('button',{name:'Salvar equipamento'})).toBeEnabled();await dialog.getByLabel('Modelo',{exact:true}).fill('GA20');await expect(dialog.getByLabel('Nome / descrição *')).toHaveValue('Compressor GA20 - Série ABC12345');await dialog.getByRole('button',{name:'Salvar equipamento'}).click();await expect(dialog.getByText('M8 recusou o cadastro')).toBeVisible();expect(submitted.ownership).toBe('customer');expect(submitted.changes).toEqual({nome:'Compressor GA20 - Série ABC12345',modeloGerador:'GA20'});await expect(dialog.getByLabel('Modelo',{exact:true})).toHaveValue('GA20');reject=false;await page.screenshot({path:'/tmp/equipment-edit.png'});await dialog.getByRole('button',{name:'Salvar equipamento'}).click();await expect(dialog).toHaveCount(0);await expect(page.getByRole('dialog',{name:'Proposta',exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'Equipamento'})).toHaveValue('Compressor GA20 - Série ABC12345');await expect(page.getByTestId('selected')).toHaveText('10');expect(await page.evaluate(()=>!!(window as any).parentSubmitted)).toBe(false);
 }finally{await browser.close();}
});

test('editing selects the previous customer, requires the reason and resumes pending transfer; dimensions fit mobile',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{EquipmentEditDialog}from'./components/equipment-edit-button';createRoot(document.getElementById('root')).render(<EquipmentEditDialog id="10" onClose={()=>{}} onSaved={()=>{window.saved=true}}/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outfile:'app.js',jsx:'automatic',loader:{'.css':'empty'}});
 const browser=await chromium.launch();try{
 const page=await browser.newPage({viewport:{width:390,height:844}});let submitted:any,attempts=0,pending=false;
 const data={id:'10',version:'a'.repeat(64),ownership:'customer',customers:[{id:'m8:20',name:'Cliente anterior'},{id:'m8:40',name:'Outro cliente ativo'}],values:{nome:'Compressor',apelido:'',modeloGerador:'GA10',numeroSerieGerador:'SN123',referenciaFabricante:'',potencia:'',tensao:'',capacidadeNominal:'',informacoesComplementares:'',produtoAltura:'1.2',produtoLargura:'0.8',produtoComprimento:'2',pesoBruto:'0'}};
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/api/equipment-edit'){
   if(url.searchParams.get('search')==='customers')return route.fulfill({json:{rows:[{id:'m8:30',name:'Novo cliente'}]}});
   if(route.request().method()==='PATCH'){submitted=route.request().postDataJSON();attempts++;pending=attempts===1;return route.fulfill({json:{equipment:{id:'10',name:'Compressor'},integrationPending:pending,integrationError:pending?'M8 indisponível':null}});}
   return route.fulfill({json:{...data,transfer:pending?{fromName:'Cliente anterior',toName:'Novo cliente',reason:'Venda',status:'pending'}:null}});
  }
  return route.fulfill({contentType:'text/html',body:`<style>body{margin:0;font-family:Arial}${readFileSync('components/equipment-edit.css','utf8')}${readFileSync('components/order-search-select.css','utf8')}</style><div id="root"></div>`});
 });
 await page.goto('http://localhost/equipamentos');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const dialog=page.getByRole('dialog',{name:'Editar equipamento',exact:true});
 await expect(dialog.getByLabel('Altura (m)',{exact:true})).toHaveValue('1.2');
 for(const label of ['Largura (m)','Comprimento (m)','Peso bruto (kg)'])await expect(dialog.getByLabel(label,{exact:true})).toBeVisible();
 await expect(dialog.getByText('Cliente anterior, Outro cliente ativo',{exact:true})).toBeVisible();
 await expect(dialog.getByRole('combobox',{name:'Novo cliente do equipamento',exact:true})).toHaveCount(0);
 await dialog.getByRole('button',{name:'Alterar cliente'}).click();
 await dialog.getByLabel('Cliente a substituir',{exact:true}).selectOption('m8:20');
 await dialog.getByRole('combobox',{name:'Novo cliente do equipamento',exact:true}).click();await page.getByRole('option',{name:/Novo cliente/}).click();
 await dialog.getByRole('button',{name:'Salvar equipamento'}).click();expect(attempts).toBe(0);
 await dialog.getByLabel('Motivo da mudança',{exact:true}).fill('Venda');await dialog.getByRole('button',{name:'Salvar equipamento'}).click();
 await expect(dialog.getByRole('button',{name:'Conferir mudança de cliente'})).toBeVisible();expect(submitted.customerChange).toEqual({from:'m8:20',to:'m8:30',reason:'Venda'});expect(submitted.changes).toEqual({});
 await expect(dialog.getByLabel('Altura (m)',{exact:true})).toBeDisabled();
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await page.screenshot({path:'/tmp/equipment-customer-transfer-mobile.png',fullPage:true});
 await dialog.getByRole('button',{name:'Conferir mudança de cliente'}).click();await expect.poll(()=>attempts).toBe(2);expect(submitted.retryCustomerTransfer).toBe(true);expect(submitted.customerChange).toBeUndefined();await expect.poll(()=>page.evaluate(()=>!!(window as any).saved)).toBe(true);
 }finally{await browser.close();}
});
