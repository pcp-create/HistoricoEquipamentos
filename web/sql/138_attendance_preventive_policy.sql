BEGIN;
ALTER TABLE service_order_registries ADD COLUMN IF NOT EXISTS creates_maintenance_plan boolean NOT NULL DEFAULT false;
ALTER TABLE service_order_registries ADD COLUMN IF NOT EXISTS maintenance_interval_hours numeric;
-- Preserve explicitly configured hourly cycles from the former scheduling settings.
UPDATE service_order_registries r SET creates_maintenance_plan=true,maintenance_interval_hours=(p->>'hours')::numeric
FROM web_service_schedule_settings s, LATERAL jsonb_array_elements(coalesce(s.document->'preventiveTypes','[]'::jsonb)) p
WHERE s.id=1 AND r.kind='service-types' AND r.name=p->>'m8Identifier'
 AND NOT r.creates_maintenance_plan AND r.maintenance_interval_hours IS NULL
 AND jsonb_typeof(p->'hours')='number' AND (p->>'hours')::numeric BETWEEN 0.001 AND 1000000;
ALTER TABLE service_order_registries ADD CONSTRAINT service_type_preventive_interval CHECK (
 (maintenance_interval_hours IS NULL OR maintenance_interval_hours BETWEEN 0.001 AND 1000000)
 AND (NOT creates_maintenance_plan OR (kind='service-types' AND maintenance_interval_hours IS NOT NULL))
);
COMMIT;
