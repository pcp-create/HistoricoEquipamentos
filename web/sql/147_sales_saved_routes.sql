BEGIN;
CREATE TABLE IF NOT EXISTS web_sales_saved_routes (
 id uuid PRIMARY KEY,
 owner_email text NOT NULL,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
 document jsonb NOT NULL CHECK (jsonb_typeof(document)='object'),
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS web_sales_saved_routes_owner ON web_sales_saved_routes(owner_email,updated_at DESC);
ALTER TABLE web_sales_saved_routes ENABLE ROW LEVEL SECURITY;
COMMIT;
