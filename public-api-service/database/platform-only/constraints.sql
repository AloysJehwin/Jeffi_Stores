ALTER TABLE ONLY public.public_api_idempotency ADD CONSTRAINT public_api_idempotency_pkey PRIMARY KEY (scope, idem_key);
ALTER TABLE ONLY public.public_api_idempotency ADD CONSTRAINT public_api_idempotency_status_check CHECK (status IN ('in_progress','done'));
