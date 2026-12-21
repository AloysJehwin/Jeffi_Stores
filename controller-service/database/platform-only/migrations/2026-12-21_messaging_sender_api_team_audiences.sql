-- Two platform number roles: api (the WhatsApp API / SMS service's own number) and team (Team WhatsApp, the chats a
-- Showcase hand-off opens). Team is WhatsApp only, like admin. The schema diff never changes an existing CHECK, so
-- the checks are swapped here. Safe to run twice.
ALTER TABLE public.tenant_messaging_senders DROP CONSTRAINT IF EXISTS tenant_messaging_senders_audience_check;
ALTER TABLE public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_audience_check CHECK (audience IN ('customer','admin','ecom','inbox','api','team'));
ALTER TABLE public.tenant_messaging_senders DROP CONSTRAINT IF EXISTS tenant_messaging_senders_audience_channel_check;
ALTER TABLE public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_audience_channel_check CHECK (audience NOT IN ('admin','team') OR channel = 'whatsapp');
