-- tenant_messaging_senders.provider gains 'meta': a WhatsApp number a store connected itself through Meta Embedded
-- Signup (Settings > WhatsApp), sent straight through the Cloud API. The schema diff never changes an existing CHECK,
-- so it is swapped here. Safe to run twice.
ALTER TABLE public.tenant_messaging_senders DROP CONSTRAINT IF EXISTS tenant_messaging_senders_provider_check;
ALTER TABLE public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_provider_check CHECK (provider IN ('twilio','aws','meta'));
