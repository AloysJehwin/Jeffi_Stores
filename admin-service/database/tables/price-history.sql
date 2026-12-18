-- admin-service: selling-price history for the "prior price" shown next to a discount
-- (Consumer Protection (E-Commerce) Rules, rule 4(13)). Rows are appended by the
-- track_product_prices triggers whenever a product, variant or sub-variant price changes;
-- the product row of a product with variants holds its "from" price.

CREATE TABLE public.product_price_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    variant_id uuid,
    sub_variant_id uuid,
    price numeric(12,2) NOT NULL,
    price_ex_gst numeric(12,2),
    mrp numeric(12,2),
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
