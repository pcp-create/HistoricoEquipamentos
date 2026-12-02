// Resolve names without joining multiple portal accounts into the paginated records.
export const opportunitySellerNameSql = `COALESCE(
 (SELECT NULLIF(btrim(s.display_name),'') FROM web_user_access s
 WHERE lower(s.email)=lower(COALESCE(NULLIF(btrim(o.commercial->>'sellerEmail'),''),o.created_by))
 ORDER BY s.email LIMIT 1),
 NULLIF(btrim(o.commercial->>'sellerEmail'),''),NULLIF(btrim(o.created_by),''))`;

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
