-- controller-service: mails to businesses that never asked (docs/SHOP_EMAILS.md). Platform-only: the console writes them.

-- One row: how they go out. Nothing does before somebody switches it on (mode).
CREATE TABLE IF NOT EXISTS public.outreach_mail_settings (
    id smallint NOT NULL DEFAULT 1,
    mode text NOT NULL DEFAULT 'draft',
    from_name text NOT NULL DEFAULT '',
    from_address text NOT NULL DEFAULT '',
    postal_address text NOT NULL DEFAULT '',
    test_addresses text[] NOT NULL DEFAULT '{}',
    daily_limit integer NOT NULL DEFAULT 20,
    gap_minutes integer NOT NULL DEFAULT 10,
    stopped_at timestamp with time zone,               -- sending stopped by itself, stopped_reason says why
    stopped_reason text,
    counts_from timestamp with time zone,              -- a person let it go on: what came back before counts no more
    updated_by uuid,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- What the name servers said about a domain that mails would go to. No address is kept here.
CREATE TABLE IF NOT EXISTS public.outreach_mail_domains (
    domain text NOT NULL,
    mail_host text,
    fault text,
    checked_at timestamp with time zone NOT NULL DEFAULT now()
);

-- One business written to: the first mail, its follow-ups (outreach_mails) and how it ended. A workflow step waits on it.
-- The words go after some months; the row stays, so that nobody gets a second first mail.
CREATE TABLE IF NOT EXISTS public.outreach_mail_threads (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    token text NOT NULL,                               -- in the opt-out link and the reply address
    address text NOT NULL,
    name text NOT NULL,
    country text NOT NULL,
    zone text NOT NULL,                                -- IANA time zone of the place: mails arrive in its working hours
    shop_id uuid,                                      -- the shop on our list (outreach_shops)
    found_on text,                                     -- where the address is public, as the mail says it
    seen_on text,                                      -- what a person saw on the business's own page, where the law asks for it
    address_check jsonb,
    preview_url text,
    state text NOT NULL DEFAULT 'draft',
    reason text,
    is_test boolean NOT NULL DEFAULT false,
    wait_days integer NOT NULL DEFAULT 10,
    waits_until timestamp with time zone,              -- after the last mail: no answer by then ends it
    run_id uuid NOT NULL,                              -- no foreign key: a run that is gone stops the mails
    run_key text NOT NULL,                             -- the step's turn in that run: after a crash it finds its own again
    workflow_id uuid,
    released_by text,
    answer text,
    replied_at timestamp with time zone,
    conversation_id uuid,                              -- its conversation in Support
    ended_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.outreach_mails (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    thread_id uuid NOT NULL,
    step smallint NOT NULL,                            -- 0: the first mail, then the follow-ups
    subject text NOT NULL,
    body text NOT NULL,
    after_days integer NOT NULL DEFAULT 0,             -- days after the mail before it
    due_at timestamp with time zone,
    claimed_at timestamp with time zone,               -- taken for sending: never taken twice
    sent_at timestamp with time zone,
    message_id text,
    tries smallint NOT NULL DEFAULT 0,
    error text
);
