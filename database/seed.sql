-- SmartWaste Demonstration Seed Data (PostgreSQL / Supabase)
INSERT INTO roles (name, description) VALUES
  ('citizen', 'Urban resident with street-level schedule, tracking, AI, and complaint access'),
  ('worker', 'Sanitation field worker with assigned vehicle, route, and complaint resolution tools'),
  ('supervisor', 'Ward supervisor monitoring daily route execution and bin alerts'),
  ('admin', 'Municipal administrator with full city configuration, user governance, and analytics')
ON CONFLICT (name) DO NOTHING;

INSERT INTO waste_categories (code, name, color_hex, disposal_instructions) VALUES
  ('wet', 'Wet Organic Waste', '#15803D', 'Food scraps, vegetable peels, coffee grounds, and garden trimmings in green bin.'),
  ('dry', 'Dry Solid Waste', '#2563EB', 'Non-recyclable packaging, soiled paper, and wrappers in blue bin.'),
  ('recyclable', 'Clean Recyclables', '#0D9488', 'Rinsed PET bottles, cardboard, glass jars, and aluminum cans.'),
  ('hazardous', 'Domestic Hazardous', '#DC2626', 'Batteries, expired medicines, paint cans, and chemical containers.'),
  ('special', 'E-Waste & Bulk Special', '#D97706', 'Cables, circuit boards, small appliances, and bulky household items.')
ON CONFLICT (code) DO NOTHING;
