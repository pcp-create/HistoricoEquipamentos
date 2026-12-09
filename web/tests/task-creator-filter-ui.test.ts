import {test} from 'node:test';import {build} from 'esbuild';import {createServer} from 'node:http';import {chromium,expect} from '@playwright/test';

test('creator filter selects creators and system without exposing restricted task creators, and clears correctly',async()=>{
 const compiled=await build({stdin:{contents:`import React from'react';import{createRoot}from'react-dom/client';import Tasks from './components/tasks-dashboard.preview';createRoot(document.getElementById('root')).render(<Tasks/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',outdir:'out',loader:{'.png':'dataurl'},plugins:[{name:'navigation',setup(b){b.onResolve({filter:/^(next\/link|next\/navigation|\.\/site-header)$/},args=>({path:args.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path==='next/link'?`import React from 'react';export default p=>React.createElement('a',p,p.children)`:args.path==='next/navigation'?`export const useSearchParams=()=>new URLSearchParams();export const usePathname=()=>'/tarefas';export const useRouter=()=>({push(){},replace(){},refresh(){}});`:'export default ()=>null',loader:'js',resolveDir:process.cwd()}));}}]});
 const tasks=[{id:'1',title:'Tarefa da Ana',created_by:'ana@test.com',creator_name:'Ana'}, {id:'2',title:'Tarefa do Beto',created_by:'beto@test.com',creator_name:'Beto'}, {id:'3',title:'Tarefa automática',created_by:'Sistema',creator_name:'Sistema'}, {id:'4',title:'Tarefa restrita',redacted:true,created_by:'secret@test.com',creator_name:'Privado'}].map(t=>({...t,assigned_to:t.id==='1'?'ana@test.com':t.id==='2'?'beto@test.com':null,status:'not_started',priority:'normal',origin:'Manual',source_key:'manual:'+t.id,created_at:'2026-11-20T10:00:00Z',followers:[]}));
 const server=createServer((req,res)=>{if(req.url?.startsWith('/api/task-stages')){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({stages:[]}));}if(req.url?.startsWith('/api/tasks')){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({tasks,users:[{email:'ana@test.com',display_name:'Ana',department:'Comercial'},{email:'beto@test.com',display_name:'Beto',department:'Compras'}],email:'me@test.com'}));}res.setHeader('Content-Type','text/html');res.end(`<style>${compiled.outputFiles.find(f=>f.path.endsWith('.css'))!.text}</style><div id="root"></div><script>${compiled.outputFiles.find(f=>f.path.endsWith('.js'))!.text}</script>`);});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{const page=await browser.newPage();await page.goto('http://127.0.0.1:'+(server.address() as any).port);await page.getByText('Filtros de pesquisa',{exact:true}).click();const filter=page.getByLabel('Criado por',{exact:true});await expect(filter.locator('option')).toContainText(['Todos os criadores','Ana','Beto','Sistema']);await filter.selectOption({label:'Ana'});await expect(page.locator('.task-kanban-card')).toHaveCount(1);await expect(page.locator('.task-kanban-card')).toContainText('Tarefa da Ana');await filter.selectOption({label:'Sistema'});await expect(page.locator('.task-kanban-card')).toContainText('Tarefa automática');await page.getByRole('button',{name:'Limpar',exact:true}).click();await expect(filter).toHaveValue('all');await expect(page.locator('.task-kanban-card')).toHaveCount(4);
 await page.getByRole('button',{name:'Filtrar Responsável',exact:true}).click();
 const people=page.getByRole('dialog',{name:'Filtro de Responsável',exact:true});
 await people.getByLabel('Selecionar tudo',{exact:true}).uncheck();
 await people.getByLabel('Ana',{exact:true}).check();
 await people.getByLabel('Beto',{exact:true}).check();
 await people.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(page.locator('.task-kanban-card')).toHaveCount(2);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Filtrar Setor do responsável',exact:true}).click();
 const sectors=page.getByRole('dialog',{name:'Filtro de Setor do responsável',exact:true});
 await sectors.getByLabel('Selecionar tudo',{exact:true}).uncheck();
 await sectors.getByLabel('Comercial',{exact:true}).check();
 await sectors.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(page.locator('.task-kanban-card')).toHaveCount(1);
 await expect(page.locator('.task-kanban-card')).toContainText('Tarefa da Ana');
 await page.getByRole('button',{name:'Filtrar Responsável',exact:true}).click();
 await expect(people.getByLabel('Ana',{exact:true})).toHaveCount(1);
 await expect(people.getByLabel('Beto',{exact:true})).toHaveCount(0);
 await people.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Filtrar Setor do responsável',exact:true}).click();
 await expect(sectors).toHaveCSS('overflow-y','hidden');
 await sectors.getByLabel('Compras',{exact:true}).check();
 await sectors.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(page.locator('.task-kanban-card')).toHaveCount(2);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Limpar',exact:true}).click();
 await expect(page.locator('.task-kanban-card')).toHaveCount(4);

 }finally{await browser.close();await new Promise<void>(r=>server.close(()=>r()));}
});
