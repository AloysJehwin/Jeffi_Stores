-- Twilio and AWS senders use the platform's accounts, so the masked hints of old per-sender keys leave meta.
-- The encrypted copies in config_enc cannot be edited from SQL: they are ignored and go when the number is saved
-- again. Meta numbers (a store's own token) are not touched. Safe to run twice.
UPDATE public.tenant_messaging_senders
   SET meta = meta - ARRAY['has_auth_token', 'has_api_key_secret', 'has_secret_access_key',
                           'account_sid_last4', 'api_key_sid_last4', 'access_key_id_last4']
 WHERE provider <> 'meta'
   AND meta ?| ARRAY['has_auth_token', 'has_api_key_secret', 'has_secret_access_key',
                     'account_sid_last4', 'api_key_sid_last4', 'access_key_id_last4'];
