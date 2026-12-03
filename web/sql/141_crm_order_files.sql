BEGIN READ WRITE;
ALTER TABLE crm_order_links ADD COLUMN IF NOT EXISTS attachments_pending boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS crm_order_files (
 link_id uuid NOT NULL REFERENCES crm_order_links(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('proposal','purchase')),
 filename text NOT NULL,content bytea NOT NULL,
 PRIMARY KEY(link_id,kind)
);
ALTER TABLE crm_order_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_order_files FROM PUBLIC,anon,authenticated;
COMMIT;
