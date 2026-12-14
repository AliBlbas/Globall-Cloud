-- Metadata-only preflight. Run against the dedicated staging project, not production.
-- Every listed component should be present before authenticated warehouse pilot testing.
WITH required(schema_name, relation_name) AS (VALUES
  ('public', 'staff'),
  ('public', 'customer_directory'),
  ('public', 'shipments'),
  ('public', 'warehouse_receipts'),
  ('public', 'warehouse_receipt_cartons'),
  ('public', 'notification_outbox'),
  ('public', 'cargo_loads'),
  ('public', 'cargo_load_items'),
  ('public', 'shipment_invoices'),
  ('storage', 'buckets')
)
SELECT schema_name || '.' || relation_name AS component,
  to_regclass(format('%I.%I', schema_name, relation_name)) IS NOT NULL AS present
FROM required
ORDER BY component;
