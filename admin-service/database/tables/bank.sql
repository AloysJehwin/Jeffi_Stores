-- admin-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Finance → Bank (infra/shared/store-core/src/lib/finance/bank-reconciliation): the store's bank statements and what
-- each line was matched to in the books. Amounts are integer paise. Statement files are parsed in memory, never kept.


--
-- Name: bank_accounts; Type: TABLE; Schema: public; Owner: -
-- A bank account the store uploads statements for. Only the last four digits of the number are stored.
--

CREATE TABLE public.bank_accounts (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    bank_code character varying(32) NOT NULL,
    bank_name text NOT NULL,
    account_last4 character varying(4),
    ifsc character varying(11),
    nickname text,
    account_holder text,
    currency character(3) DEFAULT 'INR'::bpchar NOT NULL,
    opening_balance_paise bigint DEFAULT 0 NOT NULL,
    opening_balance_date date,
    archived_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: bank_statement_imports; Type: TABLE; Schema: public; Owner: -
-- One uploaded statement. file_sha256 spots the same file uploaded again; counts are as imported. Undo deletes the
-- lines nothing is linked to and keeps the rest (status 'undone').
--

CREATE TABLE public.bank_statement_imports (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    account_id uuid NOT NULL,
    file_name text NOT NULL,
    file_sha256 character(64) NOT NULL,
    file_kind character varying(8) NOT NULL,
    format text NOT NULL,
    bank_code character varying(32) NOT NULL,
    period_from date,
    period_to date,
    opening_balance_paise bigint,
    closing_balance_paise bigint,
    line_count integer DEFAULT 0 NOT NULL,
    imported_count integer DEFAULT 0 NOT NULL,
    duplicate_count integer DEFAULT 0 NOT NULL,
    credit_paise bigint DEFAULT 0 NOT NULL,
    debit_paise bigint DEFAULT 0 NOT NULL,
    auto_matched_count integer DEFAULT 0 NOT NULL,
    warnings jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(12) DEFAULT 'imported'::character varying NOT NULL,
    imported_by uuid,
    imported_at timestamp with time zone DEFAULT now() NOT NULL,
    undone_by uuid,
    undone_at timestamp with time zone,
    kept_count integer DEFAULT 0 NOT NULL
);


--
-- Name: bank_transactions; Type: TABLE; Schema: public; Owner: -
-- One statement line. fingerprint (lib/finance/bank-reconciliation/fingerprint.ts) is unique per account, so a line
-- in two overlapping statements is stored once. matched_paise: linked (or categorised) so far; match_status follows it.
-- suggestion: the matcher's best likely candidate set, accepted in one click.
--

CREATE TABLE public.bank_transactions (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    account_id uuid NOT NULL,
    import_id uuid NOT NULL,
    line_index integer NOT NULL,
    txn_date date NOT NULL,
    value_date date,
    description text NOT NULL,
    reference text,
    debit_paise bigint DEFAULT 0 NOT NULL,
    credit_paise bigint DEFAULT 0 NOT NULL,
    balance_paise bigint,
    channel character varying(16) DEFAULT 'other'::character varying NOT NULL,
    utr text,
    counterparty text,
    counterparty_vpa text,
    counterparty_kind character varying(24) DEFAULT 'unknown'::character varying NOT NULL,
    counterparty_brand text,
    fingerprint character(64) NOT NULL,
    match_status character varying(12) DEFAULT 'unmatched'::character varying NOT NULL,
    matched_paise bigint DEFAULT 0 NOT NULL,
    category character varying(24),
    category_auto boolean DEFAULT false NOT NULL,
    suggestion jsonb,
    note text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: bank_matches; Type: TABLE; Schema: public; Owner: -
-- A bank line linked to one finance record (record_type + record_id, e.g. a Razorpay settlement, an order, an expense
-- payment), for amount_paise of it: one credit can settle many orders and one payment can be split over lines.
-- Unique per line and record, so running the matcher again never links twice. source: auto (a sure match) or manual.
--

CREATE TABLE public.bank_matches (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    bank_transaction_id uuid NOT NULL,
    record_type character varying(32) NOT NULL,
    record_id text NOT NULL,
    amount_paise bigint NOT NULL,
    source character varying(8) DEFAULT 'manual'::character varying NOT NULL,
    confidence smallint DEFAULT 0 NOT NULL,
    reason character varying(32),
    note text,
    matched_by uuid,
    matched_at timestamp with time zone DEFAULT now() NOT NULL
);
