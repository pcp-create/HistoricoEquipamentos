BEGIN READ WRITE;
-- Expand supported ERP identities; never renumber historical documents.
DO $$
DECLARE t text; fn text; definition text;
BEGIN
 FOREACH t IN ARRAY ARRAY['web_quotes','web_order_profit','service_order_submissions','service_order_edits','web_warehouse_delivery_items','web_warehouse_material_additions','web_warehouse_flow_changes','web_order_attachment_uploads','crm_opportunities','crm_order_links'] LOOP
  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I',t,t||'_company_id_check');
  EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (company_id IN (1,2,27404,29164,29165))',t,t||'_company_id_check');
 END LOOP;
 FOR fn IN SELECT oid::regprocedure::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('web_auto_schedule_changed_order','web_auto_schedule_existing_orders') LOOP
  SELECT pg_get_functiondef(fn::regprocedure) INTO definition;
  definition:=replace(definition,'(1,2,27404)','(1,2,27404,29164,29165)');
  definition:=replace(definition,'(1, 2, 27404)','(1,2,27404,29164,29165)');
  EXECUTE definition;
 END LOOP;
END $$;
COMMIT;
