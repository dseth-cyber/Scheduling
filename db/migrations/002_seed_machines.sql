-- 002_seed_machines.sql — default machine list (mirrors server.js seedDefaults).
-- Dev convenience; only inserts when the table is empty so it is safe to re-run.
INSERT INTO machines (process, machine_name)
SELECT * FROM (VALUES
  ('printing',   'Printer 1'),
  ('laminating', 'Laminator 1'),
  ('laminating', 'Laminator 2'),
  ('rewinding',  'Rewinder 1'),
  ('rewinding',  'Rewinder 2'),
  ('rewinding',  'Rewinder 3'),
  ('rewinding',  'Rewinder 4'),
  ('bag_making', 'BM 1'),
  ('bag_making', 'BM 2'),
  ('bag_making', 'BM 3'),
  ('bag_making', 'BM 4'),
  ('bag_making', 'BM 5'),
  ('bag_making', 'BM 6')
) AS v(process, machine_name)
WHERE NOT EXISTS (SELECT 1 FROM machines);
