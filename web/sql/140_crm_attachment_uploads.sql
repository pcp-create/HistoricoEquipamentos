BEGIN READ WRITE;
CREATE TABLE IF NOT EXISTS crm_attachment_uploads (
 id uuid PRIMARY KEY, proposal_id uuid NOT NULL REFERENCES crm_proposals(id) ON DELETE CASCADE,
 actor text NOT NULL, filename text NOT NULL, total_size integer NOT NULL CHECK(total_size BETWEEN 1 AND 10485760),
 content bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(octet_length(content)<=total_size)
);
ALTER TABLE crm_attachment_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_attachment_uploads FROM PUBLIC,anon,authenticated;
COMMIT;
