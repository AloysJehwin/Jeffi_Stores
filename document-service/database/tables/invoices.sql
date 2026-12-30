-- document-service: tables. Load order comes from infra/scripts/db-files.mjs.

-- Generated from live RDS jeffi_stores on 2026-06-30
-- Schema-only dump, no owner, no acl


--
-- Name: cash_sale_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cash_sale_items (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    sale_id uuid NOT NULL,
    product_id uuid,
    variant_id uuid,
    product_name character varying NOT NULL,
    product_sku character varying,
    variant_name character varying,
    hsn_code character varying,
    gst_rate numeric DEFAULT 18 NOT NULL,
    quantity numeric NOT NULL,
    unit_price numeric NOT NULL,
    discount_amount numeric DEFAULT 0 NOT NULL,
    tax_amount numeric DEFAULT 0 NOT NULL,
    total_price numeric NOT NULL,
    taxable_amount numeric DEFAULT 0 NOT NULL,
    cgst_amount numeric DEFAULT 0 NOT NULL,
    sgst_amount numeric DEFAULT 0 NOT NULL,
    igst_amount numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sub_variant_id uuid,
    sub_variant_name character varying,
    buy_unit character varying(20),
    buy_mode character varying(10) DEFAULT 'unit'::character varying,
    -- What the line's goods cost the store when they were sold; NULL when it had no cost price for them.
    cost_amount numeric(14,4)
);


--
-- Name: cash_sales; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cash_sales (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    sale_number character varying NOT NULL,
    invoice_number character varying,
    invoice_date timestamp with time zone DEFAULT now(),
    financial_year character varying,
    sequence_number integer,
    customer_name character varying DEFAULT 'Walk-in Customer'::character varying NOT NULL,
    customer_phone character varying,
    payment_mode character varying DEFAULT 'cash'::character varying NOT NULL,
    payment_status character varying DEFAULT 'paid'::character varying NOT NULL,
    subtotal numeric NOT NULL,
    tax_amount numeric DEFAULT 0 NOT NULL,
    total_amount numeric NOT NULL,
    taxable_amount numeric DEFAULT 0 NOT NULL,
    cgst_amount numeric DEFAULT 0 NOT NULL,
    sgst_amount numeric DEFAULT 0 NOT NULL,
    igst_amount numeric DEFAULT 0 NOT NULL,
    is_igst boolean DEFAULT false NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    search_vector tsvector,
    status character varying DEFAULT 'active'::character varying NOT NULL,
    razorpay_payment_id text,
    currency character(3) DEFAULT 'INR'::bpchar NOT NULL,
    -- As orders.tax_lines and orders.prices_include_tax.
    tax_lines jsonb,
    prices_include_tax boolean
);


--
-- Name: cash_sale_drafts; Type: TABLE; Schema: public; Owner: -
-- Held (parked) cash-sale bills as typed, several per admin. Complete Sale turns one into a cash_sales row
-- and deletes it; nothing here touches stock or invoice numbers. assignments: {batches, batch_labels, serials}.
--

CREATE TABLE public.cash_sale_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid NOT NULL,
    label character varying(80),
    payment_mode character varying(16) DEFAULT 'cash'::character varying NOT NULL,
    notes text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    assignments jsonb DEFAULT '{}'::jsonb NOT NULL,
    total_estimate numeric(12,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoices (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    order_id uuid,
    invoice_number character varying(50),
    financial_year character varying(10),
    sequence_number integer,
    pdf_url character varying(500),
    generated_at timestamp with time zone DEFAULT now(),
    sale_id uuid,
    status character varying(10) DEFAULT 'finalized'::character varying NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    currency character(3) DEFAULT 'INR'::bpchar NOT NULL,
    CONSTRAINT invoices_status_check CHECK (((status)::text = ANY ((ARRAY['draft'::character varying, 'finalized'::character varying])::text[])))
);
