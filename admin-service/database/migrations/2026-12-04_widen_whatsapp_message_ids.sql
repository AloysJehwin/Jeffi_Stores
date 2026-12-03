-- Meta Cloud API message ids (wamid.…) run past 64 characters, so inbound WhatsApp on a store's own Meta number
-- failed to save ('wa:' + id in support_messages.client_id; the id in admin_agent_messages.provider_sid).
-- Widening a varchar is metadata-only and safe to re-run.
ALTER TABLE public.support_messages ALTER COLUMN client_id TYPE character varying(128);
ALTER TABLE public.admin_agent_messages ALTER COLUMN provider_sid TYPE character varying(128);
