-- The eight standard package types as catalogue rows, with the dimensions shipping used before they were data.
-- Skips a code that already exists (any case). Also in seeds/tenant/packaging-standard.sql, which new store databases get at provisioning.
INSERT INTO packaging_boxes (name, code, kind, length_cm, breadth_cm, height_cm, max_weight_grams, sort_order)
SELECT v.name, v.code, v.kind, v.l, v.b, v.h, v.maxw, v.so
FROM (VALUES
  ('Poly cover S',       'flat_poly_s',        'poly', 15, 10,  3,  100, 10),
  ('Poly cover M',       'flat_poly_m',        'poly', 20, 15,  4,  500, 20),
  ('Poly cover L',       'flat_poly_l',        'poly', 25, 20,  5, 1500, 30),
  ('Poly cover XL',      'flat_poly_xl',       'poly', 30, 25,  5, NULL, 40),
  ('Drill bit tube',     'drill_bit_tube',     'tube', 30,  8,  8, NULL, 50),
  ('Long tube',          'long_tube',          'tube', 50,  8,  8, NULL, 60),
  ('Drill bit set case', 'drill_bit_set_case', 'case', 20, 15, 10, NULL, 70),
  ('Corrugated box',     'corrugated_box',     'box',  20, 15, 10, NULL, 80)
) AS v(name, code, kind, l, b, h, maxw, so)
WHERE NOT EXISTS (SELECT 1 FROM packaging_boxes x WHERE lower(x.code) = lower(v.code));
