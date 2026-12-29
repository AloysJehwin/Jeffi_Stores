--
-- Sign-in links that already know an owner's mobile (controller-service/src/lib/ecom/sign-in-link.ts): the call
-- workflow sends one once the owner's Showcase is made. The address carries only a random code; the number stays
-- here. A row lives 30 days and is deleted when the next link is made after it ended.
--
CREATE TABLE IF NOT EXISTS public.owner_sign_in_links (
    id          uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    code_hash   character varying(64) NOT NULL,           -- sha256 of the code; the code itself is never stored
    phone       character varying(20) NOT NULL,           -- E.164
    next_path   character varying(200),                   -- where sign-in lands (/dashboard… or /claim/…), sealed with the code
    sends       integer NOT NULL DEFAULT 0,               -- codes sent through it; used up at 10
    expires_at  timestamp with time zone NOT NULL,
    created_at  timestamp with time zone NOT NULL DEFAULT now()
);
