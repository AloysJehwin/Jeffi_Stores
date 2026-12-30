-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Numbers of new entries in the store's own format (Site Controls › Numbers, @jeffi/api-contracts numbering).
-- entry_counters: the running number of each kind and period ('-' never restarts, D2026-12-30, M2026-12, Y2026,
-- F2026), taken with one upsert so pods never hand out a value twice. entry_number_claims: a number is reserved
-- here before its entry is saved, so two entries drawing the same random part can't both get it.
--

CREATE TABLE public.entry_counters (
    kind character varying(30) NOT NULL,
    period character varying(20) NOT NULL,
    value bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.entry_number_claims (
    kind character varying(30) NOT NULL,
    number character varying(40) NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL
);
