import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectionCompanyIds,projectionFactKinds,projectionIntegrationComplete} from '../lib/sales-projection/integration-completeness';
test('all establishments and commercial collections are required, including historical Criciúma',()=>{
 const rows=projectionCompanyIds.flatMap(company_id=>projectionFactKinds.map(kind=>({company_id,kind})));
 assert.equal(projectionIntegrationComplete(rows),true);
 assert.equal(projectionIntegrationComplete(rows.filter(row=>![29164,29165].includes(row.company_id))),false);
 for(let i=0;i<rows.length;i++)assert.equal(projectionIntegrationComplete([...rows.slice(0,i),...rows.slice(i+1),rows[(i+1)%rows.length]]),false);
 assert.equal(projectionIntegrationComplete([...rows,{company_id:1,kind:'future-collection'}]),true);
 assert.equal(projectionIntegrationComplete([]),false);
});
