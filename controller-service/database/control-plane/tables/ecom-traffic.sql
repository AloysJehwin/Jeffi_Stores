--
-- ecom_sessions: one row per visit to ecom.jeffistores.in (a browser tab's sessionStorage id), written by the controller's
-- POST /api/ecom/track and read by Marketing > Traffic. The Showcase model (showcase_sessions) without a site.
-- No raw IP or email: visitor_key is an HMAC of the IP and user agent, used only to tell new from returning visitors.
-- Attribution is the landing URL's (UTM tags, which ad click id it carried) and the referring host. The *_at columns stamp
-- the first time the visit reached each sign-up step, set by the funnel beacons.
--
CREATE TABLE IF NOT EXISTS public.ecom_sessions (
    id                 uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    session_id         character varying(64) NOT NULL,
    visitor_key        character varying(64) NOT NULL,
    is_new             boolean NOT NULL DEFAULT true,                  -- no visit with this visitor_key in the 90 days before
    started_at         timestamp with time zone NOT NULL DEFAULT now(),
    last_seen_at       timestamp with time zone NOT NULL DEFAULT now(),
    landing_path       character varying(500) NOT NULL DEFAULT '/',
    referrer           character varying(500),                         -- origin and path only
    ref_host           character varying(253),
    utm_source         character varying(255),
    utm_medium         character varying(255),
    utm_campaign       character varying(255),
    utm_term           character varying(255),
    utm_content        character varying(255),
    click_id           character varying(8),                           -- gclid|gbraid|wbraid|fbclid|msclkid: which ad click id the landing URL had, not its value
    device             character varying(16) NOT NULL DEFAULT 'Desktop',
    browser            character varying(32) NOT NULL DEFAULT 'Unknown',
    os                 character varying(32) NOT NULL DEFAULT 'Unknown',
    country            character(2),                                   -- a CDN geo header, else the browser's time zone or locale
    region             character varying(80),                          -- a CDN geo header only
    city               character varying(80),                          -- a CDN geo header only
    timezone           character varying(64),
    language           character varying(16),
    screen_w           smallint,
    screen_h           smallint,
    viewport_w         smallint,
    net                character varying(8),                           -- navigator.connection.effectiveType
    pageviews          integer NOT NULL DEFAULT 1,
    max_scroll         smallint NOT NULL DEFAULT 0,                    -- deepest scroll, % of the page
    engaged_ms         integer NOT NULL DEFAULT 0,                     -- time the page was visible
    signup_at          timestamp with time zone,                       -- created an account
    applied_at         timestamp with time zone,                       -- sent a store application
    checkout_at        timestamp with time zone,                       -- started the subscription checkout
    paid_at            timestamp with time zone                        -- paid for the subscription
);

-- ecom_events: what a visit did, in order: page views, taps on outbound links, and the sign-up steps.
CREATE TABLE IF NOT EXISTS public.ecom_events (
    id          uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    session_id  character varying(64) NOT NULL,
    type        character varying(16) NOT NULL,                        -- pageview|click|signup|apply|checkout|purchase
    target      character varying(16),                                 -- click: call|whatsapp|email|map|social|link
    label       character varying(120),                                -- click: the social network or the link's host
    path        character varying(500),
    created_at  timestamp with time zone NOT NULL DEFAULT now()
);
