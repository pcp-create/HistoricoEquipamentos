import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {addProposalAttachment,addProposalAttachmentChunk} from '../lib/crm/proposal-attachments';
import {proposalAttachmentMaxBytes,proposalAttachmentChunkBytes} from '../lib/crm/attachment-limits';
test('proposal accepts 10 MB in chunks, enforces ten files and makes final retries idempotent',async()=>{
 const db=new PGlite(),g=globalThis as any,old=g.historyPool;g.historyPool={query:db.query.bind(db),connect:async()=>({query:db.query.bind(db),release(){}})};
 try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE TABLE crm_proposals(id uuid PRIMARY KEY,opportunity_id uuid);CREATE TABLE crm_events(opportunity_id uuid,proposal_id uuid,actor text,action text,details jsonb);`);
 await db.exec(readFileSync('sql/127_crm_proposal_attachments.sql','utf8'));await db.exec(readFileSync('sql/140_crm_attachment_uploads.sql','utf8'));
 const proposal=randomUUID(),upload=randomUUID();await db.query('INSERT INTO crm_proposals VALUES($1,$2)',[proposal,randomUUID()]);
 const chunk=new File([Buffer.alloc(proposalAttachmentChunkBytes,7)],'teste.pdf');
 for(let offset=0;offset<proposalAttachmentMaxBytes;offset+=chunk.size){const result=await addProposalAttachmentChunk(proposal,chunk,'seller',upload,offset,proposalAttachmentMaxBytes);assert.equal(result.complete,offset+chunk.size===proposalAttachmentMaxBytes);}
 assert.equal((await db.query<any>('SELECT octet_length(content) n FROM crm_proposal_attachments')).rows[0].n,proposalAttachmentMaxBytes);
 assert.equal((await addProposalAttachmentChunk(proposal,chunk,'seller',upload,4*chunk.size,proposalAttachmentMaxBytes)).complete,true);
 assert.equal((await db.query<any>('SELECT count(*)::int n FROM crm_events')).rows[0].n,1);
 await assert.rejects(addProposalAttachmentChunk(proposal,chunk,'other',upload,0,proposalAttachmentMaxBytes));
 await assert.rejects(addProposalAttachmentChunk(proposal,chunk,'seller',randomUUID(),0,proposalAttachmentMaxBytes+1));
 for(let i=1;i<10;i++)await addProposalAttachment(proposal,new File(['small'],'small.pdf'),'seller');
 await assert.rejects(addProposalAttachment(proposal,new File(['extra'],'extra.pdf'),'seller'),/10 anexos/);
 await assert.rejects(addProposalAttachmentChunk(proposal,chunk,'seller',randomUUID(),0,proposalAttachmentMaxBytes),/10 anexos/);
 assert.equal((await db.query<any>('SELECT count(*)::int n FROM crm_proposal_attachments')).rows[0].n,10);
 }finally{g.historyPool=old;await db.close();}
});
