import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
test('proposal quantity and price are disabled outside edit mode and editable inside it',async()=>{
 const bundle=await build({stdin:{contents:`import React,{useState}from'react';import{createRoot}from'react-dom/client';import Row from './components/quote-item-row.preview';function App(){const[locked,setLocked]=useState(true);const[item,setItem]=useState({key:'p:1:1:UN',kind:'material',code:'1',name:'Produto',unit:'UN',source:'',referencePrice:'10',minimumPrice:'5',lastPrice:'',referenceAt:'',quantity:'1',price:'20',selected:true});return <><button onClick={()=>setLocked(!locked)}>Editar</button><Row item={item} serial="" compactPricing readOnly={locked} onChange={patch=>setItem({...item,...patch})}/></>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'out',define:{'process.env':'{}'},jsx:'automatic'});
 const browser=await chromium.launch();
 try {
  const page=await browser.newPage();
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js'))!.text});
  const qty=page.getByRole('spinbutton',{name:'Quantidade',exact:true});
  const price=page.getByRole('textbox',{name:'Valor unitário (R$)',exact:true});
  await expect(qty).toBeDisabled();await expect(price).toBeDisabled();
  await expect(page.getByRole('checkbox')).toBeDisabled();
  await page.getByRole('button',{name:'Editar',exact:true}).click();
  await expect(qty).toBeEnabled();await expect(price).toBeEnabled();
  await qty.fill('2');await price.focus();await expect(price).toHaveValue('20');await price.fill('30,50');await price.blur();
  await expect(price).toHaveValue('30,50');
  await page.getByRole('button',{name:'Editar',exact:true}).click();
  await expect(price).toBeDisabled();await expect(qty).toBeDisabled();
 }finally{await browser.close();}
});
