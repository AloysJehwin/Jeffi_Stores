-- Jeffi Stores' Google tag becomes its own setting, like any store's: until now the code fell back to GT-NM2C3M85
-- when google_tag_id was empty. Also the purchase conversion of its Ads account 516-622-9990 ("Purchase (Google tag)").
-- Flagship only; a value already set is kept. Safe to run twice.
INSERT INTO site_settings (key, value, updated_at)
VALUES
  ('google_tag_id', 'GT-NM2C3M85', now()),
  ('google_ads_conversion_id', 'AW-18055362865', now()),
  ('google_ads_conversion_label', 'pwU1CM-Ov80dELHyu6FD', now())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
WHERE site_settings.value IS NULL OR btrim(site_settings.value) = '';
