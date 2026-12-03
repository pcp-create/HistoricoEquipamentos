BEGIN READ WRITE;
ALTER TABLE web_sales_visits ADD COLUMN customer_reminder jsonb;
ALTER TABLE web_sales_visit_alerts ADD COLUMN customer_message text;
COMMIT;
