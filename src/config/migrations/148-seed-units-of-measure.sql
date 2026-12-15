INSERT INTO units_of_measure (id, code, name, dimension) VALUES
  ('14800000-0000-4000-8000-000000000001', 'pcs', 'Buah', 'jumlah'),
  ('14800000-0000-4000-8000-000000000002', 'lusin', 'Lusin', 'jumlah'),
  ('14800000-0000-4000-8000-000000000003', 'kg', 'Kilogram', 'massa'),
  ('14800000-0000-4000-8000-000000000004', 'g', 'Gram', 'massa'),
  ('14800000-0000-4000-8000-000000000005', 'mg', 'Miligram', 'massa'),
  ('14800000-0000-4000-8000-000000000006', 'l', 'Liter', 'volume'),
  ('14800000-0000-4000-8000-000000000007', 'ml', 'Mililiter', 'volume'),
  ('14800000-0000-4000-8000-000000000008', 'm', 'Meter', 'panjang'),
  ('14800000-0000-4000-8000-000000000009', 'cm', 'Sentimeter', 'panjang'),
  ('14800000-0000-4000-8000-000000000010', 'mm', 'Milimeter', 'panjang')
ON CONFLICT (code) DO NOTHING;

INSERT INTO unit_conversions (id, from_unit_id, to_unit_id, factor)
SELECT seed.id, source.id, target.id, seed.factor
FROM (VALUES
  ('14800000-0000-4000-8000-000000000101'::uuid, 'kg', 'g', 1000::numeric),
  ('14800000-0000-4000-8000-000000000102'::uuid, 'g', 'kg', 0.001::numeric),
  ('14800000-0000-4000-8000-000000000103'::uuid, 'g', 'mg', 1000::numeric),
  ('14800000-0000-4000-8000-000000000104'::uuid, 'mg', 'g', 0.001::numeric),
  ('14800000-0000-4000-8000-000000000105'::uuid, 'l', 'ml', 1000::numeric),
  ('14800000-0000-4000-8000-000000000106'::uuid, 'ml', 'l', 0.001::numeric),
  ('14800000-0000-4000-8000-000000000107'::uuid, 'm', 'cm', 100::numeric),
  ('14800000-0000-4000-8000-000000000108'::uuid, 'cm', 'm', 0.01::numeric),
  ('14800000-0000-4000-8000-000000000109'::uuid, 'cm', 'mm', 10::numeric),
  ('14800000-0000-4000-8000-000000000110'::uuid, 'mm', 'cm', 0.1::numeric),
  ('14800000-0000-4000-8000-000000000111'::uuid, 'lusin', 'pcs', 12::numeric),
  ('14800000-0000-4000-8000-000000000112'::uuid, 'pcs', 'lusin', (1::numeric / 12))
) AS seed(id, source_code, target_code, factor)
JOIN units_of_measure source ON source.code = seed.source_code
JOIN units_of_measure target ON target.code = seed.target_code
ON CONFLICT (from_unit_id, to_unit_id) DO NOTHING;
