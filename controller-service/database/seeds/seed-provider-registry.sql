--
-- The providers coded in the platform, as provider_registry rows (infra/docs/PROVIDER_REGISTRY.md). Priorities reproduce
-- today's default orders: text anthropic, razer, azure; image razer, google, replicate, azure; video google,
-- replicate, azure; speech sarvam, azure; stock pexels, pixabay; embeddings razer; couriers delhivery, shiprocket;
-- platform SMS twilio, aws and WhatsApp twilio, aws, meta (the store's Site Controls choice still goes first).
-- Re-runnable: an existing row (the founder may have switched or reordered it) is left as it is.
--
INSERT INTO public.provider_registry (kind, slug, label, adapter, builtin, priority) VALUES
  ('ai', 'anthropic', 'Claude',    'builtin', true, 10),
  ('ai', 'sarvam',    'Sarvam',    'builtin', true, 15),
  ('ai', 'razer',     'Razer',     'builtin', true, 20),
  ('ai', 'google',    'Google',    'builtin', true, 30),
  ('ai', 'replicate', 'Replicate', 'builtin', true, 40),
  ('ai', 'azure',     'Azure',     'builtin', true, 90),
  ('ai', 'pexels',    'Pexels',    'builtin', true, 10),
  ('ai', 'pixabay',   'Pixabay',   'builtin', true, 20),
  ('courier', 'delhivery',  'Delhivery',  'builtin', true, 10),
  ('courier', 'shiprocket', 'Shiprocket', 'builtin', true, 20),
  ('sms', 'twilio', 'Twilio', 'builtin', true, 10),
  ('sms', 'aws',    'AWS End User Messaging', 'builtin', true, 20),
  ('whatsapp', 'twilio', 'Twilio', 'builtin', true, 10),
  ('whatsapp', 'aws',    'AWS End User Messaging', 'builtin', true, 20),
  ('whatsapp', 'meta',   'Meta Cloud API', 'builtin', true, 30)
ON CONFLICT (kind, slug) DO NOTHING;

-- Lead sources: Google Places (Outreach › Lists › Find businesses). The key is read from the env var named here.
INSERT INTO public.provider_registry (kind, slug, label, adapter, builtin, priority, credentials) VALUES
  ('places', 'google_places', 'Google Places', 'builtin', true, 10, '{"api_key": "GOOGLE_PLACES_API_KEY"}'::jsonb)
ON CONFLICT (kind, slug) DO NOTHING;
