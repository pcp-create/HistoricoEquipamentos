import nextEnv from '@next/env';
const {loadEnvConfig}=nextEnv;
loadEnvConfig(process.cwd(),false,{info(){},error(){}});
const {database}=await import('../lib/db');
const {hydrateMissingProductCosts}=await import('../lib/crm/product-costs');
const db=database();
const apply=process.argv.includes('--apply');
try {
 const ids=(await db.query('SELECT id FROM crm_proposals ORDER BY number')).rows;
 let proposals=0,items=0,remaining=0;
 for(const {id} of ids){
  const client=await db.connect();
  try {
   await client.query(apply?'BEGIN READ WRITE':'BEGIN READ ONLY');
   const row=(await client.query(`SELECT id,opportunity_id,proposal_code,document FROM crm_proposals WHERE id=$1${apply?' FOR UPDATE':''}`,[id])).rows[0];
   const next=await hydrateMissingProductCosts(row.document,client);
   const changes=next.items.flatMap((item,index)=>item.unitCost!==row.document.items[index].unitCost?[{index,code:item.code,before:row.document.items[index].unitCost??null,after:item.unitCost,source:item.unitCostSource,date:item.unitCostAt}]:[]);
   remaining+=next.items.filter(item=>item.kind==='material'&&!(Number(item.unitCost)>0)).length;
   if(changes.length){
    proposals++;items+=changes.length;
    if(apply){
     await client.query('UPDATE crm_proposals SET document=$2::jsonb,version=version+1,updated_at=now() WHERE id=$1',[id,JSON.stringify(next)]);
     await client.query('INSERT INTO crm_events(actor,action,opportunity_id,proposal_id,details) VALUES($1,$2,$3,$4,$5::jsonb)',['Sistema','Custo de produtos atualizado',row.opportunity_id,id,JSON.stringify({rule:'average_or_latest_purchase_supplier',changes})]);
    }
    console.log(JSON.stringify({proposal:row.proposal_code,correctedItems:changes.length}));
   }
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }
 console.log(JSON.stringify({apply,proposals,items,remaining}));
}finally{await db.end();}
