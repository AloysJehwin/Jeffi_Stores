-- template.stores is new and says 'published' for every row. What the platform sends for itself and what was made by hand in
-- the controller stays there until it is marked for the stores. No store has sent with any of them.
UPDATE public.template t SET stores = 'private'
  FROM public.template_family f
 WHERE f.id = t.family_id
   AND f.tenant_id = '00000000-0000-0000-0000-000000000000' AND f.space = 'store' AND NOT f.flagship_only
   AND t.stores = 'published' AND t.published_at IS NULL
   AND (f.category IS NULL OR f.slug LIKE 'messaging/ai-%'
     OR f.slug ~ '^(outreach|owner|ops|demo|lead|signup)/' OR f.slug IN ('support/help_start', 'store/live')
     OR f.tags && ARRAY['outreach', 'platform-only']);
