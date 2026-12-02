// Resolve names without joining multiple portal accounts into the paginated records.
export const opportunitySellerNameSql = `COALESCE(
 (SELECT NULLIF(btrim(s.display_name),'') FROM web_user_access s
 WHERE lower(s.email)=lower(NULLIF(btrim(o.commercial->>'sellerEmail'),''))
 ORDER BY s.email LIMIT 1),
 NULLIF(btrim(o.commercial->>'sellerEmail'),''),'Não informado')`;

// The proposal stores the selected M8 seller's name when saved. Older drafts
// can resolve the portal account or inherit the opportunity's commercial seller.
export const proposalSellerNameSql = `COALESCE(
 NULLIF(btrim(p.document->'commercial'->>'sellerName'),''),
 (SELECT COALESCE(NULLIF(btrim(s.display_name),''),s.email) FROM web_user_access s
 WHERE s.m8_employee_id::text=NULLIF(p.document->>'seller','')
 ORDER BY s.email LIMIT 1),
 (SELECT COALESCE(NULLIF(btrim(s.display_name),''),s.email) FROM web_user_access s
 WHERE lower(s.email)=lower(NULLIF(p.document->'commercial'->>'sellerEmail',''))
 ORDER BY s.email LIMIT 1),
 NULLIF(btrim(p.document->'commercial'->>'sellerEmail'),''),
 ${opportunitySellerNameSql})`;

export const opportunitySellerIdSql = `COALESCE(
 (SELECT 'm8:'||s.m8_employee_id::text FROM web_user_access s WHERE lower(s.email)=lower(NULLIF(o.commercial->>'sellerEmail','')) ORDER BY s.email LIMIT 1),
 lower(NULLIF(o.commercial->>'sellerEmail','')),'unassigned')`;
export const proposalSellerIdSql = `COALESCE('m8:'||NULLIF(p.document->>'seller',''),
 (SELECT 'm8:'||s.m8_employee_id::text FROM web_user_access s WHERE lower(s.email)=lower(NULLIF(p.document->'commercial'->>'sellerEmail','')) ORDER BY s.email LIMIT 1),
 lower(NULLIF(p.document->'commercial'->>'sellerEmail','')),
 'name:'||lower(NULLIF(btrim(p.document->'commercial'->>'sellerName'),'')),${opportunitySellerIdSql})`;
export const proposalEstimatorIdSql = `COALESCE(lower(NULLIF(btrim(p.document->'commercial'->>'estimatorEmail'),'')),'unassigned')`;
export const proposalEstimatorNameSql = `COALESCE(
 (SELECT NULLIF(btrim(s.display_name),'') FROM web_user_access s WHERE lower(s.email)=${proposalEstimatorIdSql} ORDER BY s.email LIMIT 1),
 NULLIF(btrim(p.document->'commercial'->>'estimatorEmail'),''),'Não informado')`;
export const proposalCreatorNameSql = `COALESCE((SELECT NULLIF(btrim(s.display_name),'') FROM web_user_access s WHERE lower(s.email)=lower(p.created_by) ORDER BY s.email LIMIT 1),p.created_by)`;
