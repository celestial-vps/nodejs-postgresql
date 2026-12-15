INSERT INTO units_of_measure (id, code, name, dimension) VALUES
  ('15000000-0000-4000-8000-000000000001', 'kodi', 'Kodi', 'jumlah'),
  ('15000000-0000-4000-8000-000000000002', 'gross', 'Gross', 'jumlah'),
  ('15000000-0000-4000-8000-000000000003', 'ons', 'Ons', 'massa')
ON CONFLICT (code) DO NOTHING;

INSERT INTO unit_conversions (id, from_unit_id, to_unit_id, factor)
SELECT seed.id, source.id, target.id, seed.factor
FROM (VALUES
  ('15000000-0000-4000-8000-000000000101'::uuid, 'kodi', 'pcs', 20::numeric),
  ('15000000-0000-4000-8000-000000000102'::uuid, 'pcs', 'kodi', 0.05::numeric),
  ('15000000-0000-4000-8000-000000000103'::uuid, 'gross', 'pcs', 144::numeric),
  ('15000000-0000-4000-8000-000000000104'::uuid, 'pcs', 'gross', (1::numeric / 144)),
  ('15000000-0000-4000-8000-000000000105'::uuid, 'ons', 'g', 100::numeric),
  ('15000000-0000-4000-8000-000000000106'::uuid, 'g', 'ons', 0.01::numeric)
) AS seed(id, source_code, target_code, factor)
JOIN units_of_measure source ON source.code = seed.source_code
JOIN units_of_measure target ON target.code = seed.target_code
ON CONFLICT (from_unit_id, to_unit_id) DO NOTHING;
