-- storefront-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: ai_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ai_query_id uuid,
    user_id uuid NOT NULL,
    product_id uuid,
    signal character varying(32) NOT NULL,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_lines; Type: TABLE; Schema: public; Owner: -
--

-- Shopper-facing AI lines that name no shopper (a product's pitch), by feature and a hash of prompt and language.
CREATE TABLE public.ai_lines (
    feature character varying(40) NOT NULL,
    prompt_hash character(64) NOT NULL,
    line text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_queries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_queries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    query_text text NOT NULL,
    candidate_count integer DEFAULT 0 NOT NULL,
    recommended_count integer DEFAULT 0 NOT NULL,
    response_ms integer,
    model character varying(64),
    prompt_tokens integer,
    completion_tokens integer,
    cost_inr numeric(8,4),
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    recommended_product_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL
);
