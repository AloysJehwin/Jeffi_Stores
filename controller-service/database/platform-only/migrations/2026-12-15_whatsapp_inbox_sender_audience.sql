-- A number linked in Conversations > WhatsApp (Meta) is the store's inbox, not the number the app sends OTPs, order
-- updates and campaigns from. It moves from the customer audience to its own (inbox); the customer slot falls back
-- to the platform-assigned number (Jeffi Stores: the platform default). The schema diff never changes an existing
-- CHECK, so the checks are swapped here. Safe to run twice.
ALTER TABLE public.tenant_messaging_senders DROP CONSTRAINT IF EXISTS tenant_messaging_senders_audience_check;
ALTER TABLE public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_audience_check CHECK (audience IN ('customer','admin','ecom','inbox'));
UPDATE public.tenant_messaging_senders s
   SET audience = 'inbox', updated_at = now()
 WHERE s.provider = 'meta' AND s.channel = 'whatsapp' AND s.audience = 'customer'
   AND NOT EXISTS (SELECT 1 FROM public.tenant_messaging_senders i WHERE i.tenant_id = s.tenant_id AND i.channel = 'whatsapp' AND i.audience = 'inbox');
ALTER TABLE public.tenant_messaging_senders DROP CONSTRAINT IF EXISTS tenant_messaging_senders_inbox_check;
ALTER TABLE public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_inbox_check CHECK (audience <> 'inbox' OR (channel = 'whatsapp' AND provider = 'meta'));
