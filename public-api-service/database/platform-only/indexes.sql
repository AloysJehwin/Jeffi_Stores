CREATE INDEX IF NOT EXISTS idx_public_api_idempotency_expires ON public.public_api_idempotency (expires_at);
