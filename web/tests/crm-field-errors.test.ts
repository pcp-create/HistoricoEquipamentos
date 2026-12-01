import {test} from 'node:test';
import assert from 'node:assert/strict';
import {text,proposalDraft,emptyDraft} from '../lib/crm/model';
test('text errors distinguish missing, malformed and overlong fields',()=>{
 assert.throws(()=>text('',200,true,'Título da proposta'),/Título da proposta: preenchimento obrigatório/);
 assert.throws(()=>text(42,200,false,'Contato'),/Contato: formato inválido/);
 assert.throws(()=>text('a'.repeat(201),200,true,'Título da proposta'),/Título da proposta: limite de 200 caracteres; informado 201/);
 assert.equal(text('a'.repeat(200),200,true,'Título'),'a'.repeat(200));
});
test('proposal errors name header, backup and indexed catalogue fields',()=>{
 const draft=emptyDraft();
 assert.throws(()=>proposalDraft({...draft,notes:'x'.repeat(20001)}),/Observações: limite de 20.000 caracteres; informado 20.001/);
 assert.throws(()=>proposalDraft({...draft,commercial:{backupTerms:'x'.repeat(4001)}}),/Condições de empréstimo na proposta: limite de 4.000/);
 const item={kind:'material',code:'1',name:'Produto',quantity:'1',price:'10'};
 assert.throws(()=>proposalDraft({...draft,items:[item,{...item,code:'2',unitCost:23}]}),/Item 2 \(código 2\) — Custo unitário: formato inválido/);
 const quote={key:'a',unit:'UN',source:'',referencePrice:'',minimumPrice:'',lastPrice:'',referenceAt:''};
 assert.throws(()=>proposalDraft({...draft,items:[item,{...item,code:'2',quote:{...quote,source:'x'.repeat(2001)}}]}),/Item 2 \(código 2\) — Origem do catálogo: limite de 2.000/);
});
