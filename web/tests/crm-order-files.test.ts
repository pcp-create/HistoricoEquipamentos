import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {prepareOrderFiles,syncOrderFiles} from '../lib/crm/order-files';
test('order freezes sent PDF and purchase attachment and preserves retry state',async()=>{
 const db=new PGlite(),g=globalThis as any,old=g.historyPool,c={query:db.query.bind(db),release(){}};g.historyPool={query:db.query.bind(db),connect:async()=>c};
 try{
 await db.exec(`CREATE TABLE crm_order_links(id uuid PRIMARY KEY,attachments_pending boolean DEFAULT false,message text);
 CREATE TABLE crm_order_files(link_id uuid,kind text,filename text,content bytea,PRIMARY KEY(link_id,kind));
 CREATE TABLE crm_proposal_sent_revisions(proposal_id uuid,revision int,pdf bytea,document jsonb,names jsonb);
 CREATE TABLE service_order_registries(kind text,id int,name text);
 CREATE TABLE crm_proposal_attachments(id uuid,proposal_id uuid,filename text,content bytea);`);
 const link={id:randomUUID(),company_id:1,actor:'seller'},proposal=randomUUID(),attachment=randomUUID();
 await db.query('INSERT INTO crm_order_links(id) VALUES($1)',[link.id]);
 await db.query('INSERT INTO crm_proposal_sent_revisions VALUES($1,1,$2,$3,$4)',[proposal,Buffer.from('sent pdf'),JSON.stringify({serviceType:'1'}),JSON.stringify({customer:'Cliente'})]);
 await db.query('INSERT INTO crm_proposal_attachments VALUES($1,$2,$3,$4)',[attachment,proposal,'pedido.pdf',Buffer.from('purchase')]);
 await db.exec('BEGIN');await prepareOrderFiles(c,link.id,{id:proposal,proposal_code:'MAN0001',document:{}},{state:'sent',revision:1},attachment);await db.exec('COMMIT');
 await db.query('DELETE FROM crm_proposal_attachments WHERE id=$1',[attachment]);
 const calls:any[]=[];let fail=true;
 const upload:any=async(...args:any[])=>{calls.push(args);if(fail)throw Error('Falha simulada');return {id:'77'};};
 const failed=await syncOrderFiles(link,'123',upload);assert.equal(failed.attachmentsPending,true);
 assert.equal((await db.query<any>('SELECT attachments_pending FROM crm_order_links')).rows[0].attachments_pending,true);
 fail=false;assert.equal((await syncOrderFiles(link,'123',upload)).attachmentsPending,false);
 assert.equal((await db.query<any>('SELECT attachments_pending FROM crm_order_links')).rows[0].attachments_pending,false);
 assert.ok(calls.some(args=>args[3].toString()==='sent pdf'));assert.ok(calls.some(args=>args[3].toString()==='purchase'));assert.ok(calls.every(args=>args[1]==='123'));
 }finally{g.historyPool=old;await db.close();}
});
