import type { Cube, Measure } from './types'

// Customers, traffic, search, coupons, messages, loyalty, referrals, reviews and subscriptions.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

export const customersCube: Cube = {
  id: 'customers',
  scope: 'customers:read',
  from: 'users u',
  where: 'u.is_guest IS NOT TRUE AND u.deleted_at IS NULL AND u.merged_to_user_id IS NULL',
  time: { created: { sql: 'u.created_at', type: 'ts' }, last_login: { sql: 'u.last_login', type: 'ts' } },
  joins: {
    h: 'LEFT JOIN customer_health h ON h.user_id = u.id',
    cp: 'LEFT JOIN customer_profiles cp ON cp.user_id = u.id',
  },
  dims: {
    provider: { sql: `COALESCE(NULLIF(u.auth_provider, ''), 'email')`, kind: 'text', label: 'signInMethod' },
    customer_type: { sql: `COALESCE(NULLIF(cp.customer_type, ''), 'retail')`, kind: 'text', label: 'customerType', joins: ['cp'] },
    opted_out: { sql: 'COALESCE(u.marketing_opt_out, false)', kind: 'bool', label: 'optedOut' },
    phone_verified: { sql: 'COALESCE(u.phone_verified, false)', kind: 'bool', label: 'phoneVerified' },
    churn_risk: { sql: `COALESCE(h.churn_risk, 'unknown')`, kind: 'text', label: 'churnRisk', joins: ['h'] },
    language: { sql: `COALESCE(NULLIF(u.preferred_locale, ''), 'en')`, kind: 'text', label: 'language' },
  },
}

export const customerMeasures: Measure[] = [
  m('customers', 'new', 'customers', 'COUNT(*)', 'count', 'created'),
  m('customers', 'total', 'customers', 'COUNT(*)', 'count', null),
  m('customers', 'signed_in', 'customers', 'COUNT(*)', 'count', 'last_login'),
  m('customers', 'reachable', 'customers', 'COUNT(*) FILTER (WHERE u.marketing_opt_out IS NOT TRUE)', 'count', null),
  m('customers', 'health', 'customers', 'AVG(h.score)', 'number', null, { joins: ['h'] }),
  m('customers', 'at_risk', 'customers', `COUNT(*) FILTER (WHERE h.churn_risk = 'high')`, 'count', null, { better: 'down', joins: ['h'] }),
]

const BOTS = `bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget|python-requests|axios|node-fetch`

export const trafficCube: Cube = {
  id: 'traffic',
  scope: 'traffic:read',
  from: 'page_events pe',
  where: `COALESCE(pe.user_agent, '') !~* '${BOTS}'`,
  time: { created: { sql: 'pe.created_at', type: 'ts' } },
  dims: {
    page: { sql: `COALESCE(NULLIF(pe.page, ''), 'other')`, kind: 'text', label: 'pageType' },
    path: { sql: `COALESCE(pe.path, '/')`, kind: 'text', label: 'path' },
    referrer: { sql: `COALESCE(NULLIF(substring(pe.referrer from '^https?://([^/:?#]+)'), ''), '(direct)')`, kind: 'text', label: 'referrer' },
    utm_source: { sql: `COALESCE(NULLIF(pe.utm_source, ''), '(none)')`, kind: 'text', label: 'utmSource' },
    utm_medium: { sql: `COALESCE(NULLIF(pe.utm_medium, ''), '(none)')`, kind: 'text', label: 'utmMedium' },
    utm_campaign: { sql: `COALESCE(NULLIF(pe.utm_campaign, ''), '(none)')`, kind: 'text', label: 'utmCampaign' },
    device: {
      sql: `CASE WHEN pe.user_agent ~* 'ipad|tablet' THEN 'tablet' WHEN pe.user_agent ~* 'mobi|android|iphone' THEN 'mobile' ELSE 'desktop' END`,
      kind: 'enum',
      label: 'device',
      values: ['mobile', 'desktop', 'tablet'],
    },
    paid_click: { sql: '(COALESCE(pe.gclid, pe.gbraid, pe.wbraid) IS NOT NULL)', kind: 'bool', label: 'adClick' },
    signed_in: { sql: '(pe.user_id IS NOT NULL)', kind: 'bool', label: 'signedIn' },
  },
}

const sessionsOn = (page: string) => `COUNT(DISTINCT pe.session_id) FILTER (WHERE pe.page = '${page}')`

export const trafficMeasures: Measure[] = [
  m('traffic', 'pageviews', 'traffic', 'COUNT(*)', 'count', 'created'),
  m('traffic', 'sessions', 'traffic', 'COUNT(DISTINCT pe.session_id)', 'count', 'created'),
  m('traffic', 'visitors', 'traffic', 'COUNT(DISTINCT COALESCE(pe.user_id::text, pe.session_id))', 'count', 'created'),
  m('traffic', 'pages_per_session', 'traffic', '(COUNT(*))::numeric / NULLIF(COUNT(DISTINCT pe.session_id), 0)', 'number', 'created'),
  m('traffic', 'product_sessions', 'funnel', sessionsOn('product'), 'count', 'created'),
  m('traffic', 'cart_sessions', 'funnel', sessionsOn('cart'), 'count', 'created'),
  m('traffic', 'checkout_sessions', 'funnel', sessionsOn('checkout'), 'count', 'created'),
  m('traffic', 'order_sessions', 'funnel', sessionsOn('order_placed'), 'count', 'created'),
  m('traffic', 'conversion', 'funnel', `(${sessionsOn('order_placed')})::numeric / NULLIF(COUNT(DISTINCT pe.session_id), 0)`, 'pct', 'created'),
]

export const searchCube: Cube = {
  id: 'search',
  scope: 'traffic:read',
  from: 'search_logs sl',
  time: { created: { sql: 'sl.created_at', type: 'ts' } },
  dims: {
    query: { sql: `lower(trim(sl.query))`, kind: 'text', label: 'searchTerm' },
    found: { sql: '(COALESCE(sl.results_count, 0) > 0)', kind: 'bool', label: 'hadResults' },
  },
}

export const searchMeasures: Measure[] = [
  m('search', 'searches', 'traffic', 'COUNT(*)', 'count', 'created'),
  m('search', 'searchers', 'traffic', 'COUNT(DISTINCT COALESCE(sl.user_id::text, sl.session_id))', 'count', 'created'),
  m('search', 'no_results', 'traffic', 'COUNT(*) FILTER (WHERE COALESCE(sl.results_count, 0) = 0)', 'count', 'created', { better: 'down' }),
  m('search', 'no_result_rate', 'traffic', '(COUNT(*) FILTER (WHERE COALESCE(sl.results_count, 0) = 0))::numeric / NULLIF(COUNT(*), 0)', 'pct', 'created', { better: 'down' }),
]

export const couponsCube: Cube = {
  id: 'coupons',
  scope: 'coupons:read',
  from: 'coupon_usage cu',
  time: { used: { sql: 'cu.created_at', type: 'ts' } },
  joins: { c: 'LEFT JOIN coupons c ON c.id = cu.coupon_id' },
  dims: {
    coupon: { sql: 'cu.coupon_id::text', name: `COALESCE(c.code, 'Deleted coupon')`, kind: 'text', label: 'coupon', joins: ['c'] },
    discount_type: { sql: `COALESCE(c.discount_type, '-')`, kind: 'text', label: 'discountType', joins: ['c'] },
    automatic: { sql: 'COALESCE(c.auto_generated, false)', kind: 'bool', label: 'automatic', joins: ['c'] },
  },
}

export const couponMeasures: Measure[] = [
  m('coupons', 'redemptions', 'coupons', 'COUNT(*)', 'count', 'used'),
  m('coupons', 'discount', 'coupons', 'COALESCE(SUM(cu.discount_amount), 0)', 'money', 'used'),
  m('coupons', 'users', 'coupons', 'COUNT(DISTINCT cu.user_id)', 'count', 'used'),
  m('coupons', 'avg_discount', 'coupons', 'AVG(cu.discount_amount)', 'money', 'used'),
]

export const emailsCube: Cube = {
  id: 'emails',
  scope: 'mailer:read',
  from: 'email_logs el',
  time: { sent: { sql: 'el.sent_at', type: 'ts' } },
  dims: {
    kind: { sql: `COALESCE(NULLIF(el.kind, ''), 'other')`, kind: 'text', label: 'messageKind' },
    status: { sql: `COALESCE(NULLIF(el.status, ''), 'sent')`, kind: 'text', label: 'deliveryStatus' },
    template: { sql: `COALESCE(NULLIF(el.template_name, ''), '-')`, kind: 'text', label: 'template' },
  },
}

export const emailMeasures: Measure[] = [
  m('emails', 'sent', 'messages', 'COUNT(*)', 'count', 'sent'),
  m('emails', 'failed', 'messages', `COUNT(*) FILTER (WHERE el.status IN ('failed', 'bounced', 'error'))`, 'count', 'sent', { better: 'down' }),
  m('emails', 'recipients', 'messages', 'COUNT(DISTINCT lower(el.email))', 'count', 'sent'),
]

export const textsCube: Cube = {
  id: 'texts',
  scope: 'mailer:read',
  from: 'message_logs ml',
  time: { sent: { sql: 'ml.sent_at', type: 'ts' } },
  dims: {
    channel: { sql: `COALESCE(NULLIF(ml.channel, ''), 'sms')`, kind: 'text', label: 'messageChannel' },
    direction: { sql: `COALESCE(NULLIF(ml.direction, ''), 'outbound')`, kind: 'text', label: 'direction' },
    kind: { sql: `COALESCE(NULLIF(ml.kind, ''), 'other')`, kind: 'text', label: 'messageKind' },
    status: { sql: `COALESCE(NULLIF(ml.delivery_status, ''), NULLIF(ml.status, ''), 'sent')`, kind: 'text', label: 'deliveryStatus' },
  },
}

export const textMeasures: Measure[] = [
  m('texts', 'sent', 'messages', 'COUNT(*)', 'count', 'sent'),
  m('texts', 'failed', 'messages', `COUNT(*) FILTER (WHERE ml.status IN ('failed', 'undelivered', 'error'))`, 'count', 'sent', { better: 'down' }),
  m('texts', 'cost', 'messages', 'COALESCE(SUM(ml.price), 0)', 'charge', 'sent', { better: 'down' }),
]

export const loyaltyCube: Cube = {
  id: 'loyalty',
  scope: 'campaigns:read',
  from: 'loyalty_ledger ll',
  time: { created: { sql: 'll.created_at', type: 'ts' } },
  dims: { reason: { sql: `COALESCE(NULLIF(ll.reason, ''), 'other')`, kind: 'text', label: 'reason' } },
}

export const loyaltyMeasures: Measure[] = [
  m('loyalty', 'earned', 'programs', 'COALESCE(SUM(ll.delta) FILTER (WHERE ll.delta > 0), 0)', 'number', 'created'),
  m('loyalty', 'redeemed', 'programs', 'COALESCE(-SUM(ll.delta) FILTER (WHERE ll.delta < 0), 0)', 'number', 'created'),
  m('loyalty', 'members', 'programs', 'COUNT(DISTINCT ll.user_id)', 'count', 'created'),
]

export const referralsCube: Cube = {
  id: 'referrals',
  scope: 'campaigns:read',
  from: 'referrals rf',
  time: { invited: { sql: 'rf.invited_at', type: 'ts' }, converted: { sql: 'rf.converted_at', type: 'ts' } },
  dims: { status: { sql: `COALESCE(rf.status, 'invited')`, kind: 'text', label: 'referralStatus' } },
}

export const referralMeasures: Measure[] = [
  m('referrals', 'invites', 'programs', 'COUNT(*)', 'count', 'invited'),
  m('referrals', 'converted', 'programs', 'COUNT(*) FILTER (WHERE rf.converted_at IS NOT NULL)', 'count', 'converted'),
]

export const reviewsCube: Cube = {
  id: 'reviews',
  scope: 'reviews:read',
  from: 'product_reviews pr',
  time: { created: { sql: 'pr.created_at', type: 'ts' } },
  joins: { p: 'LEFT JOIN products p ON p.id = pr.product_id' },
  dims: {
    rating: { sql: 'pr.rating::text', kind: 'enum', label: 'rating', values: ['1', '2', '3', '4', '5'] },
    approved: { sql: 'COALESCE(pr.is_approved, false)', kind: 'bool', label: 'approved' },
    verified: { sql: 'COALESCE(pr.is_verified_purchase, false)', kind: 'bool', label: 'verifiedPurchase' },
    product: { sql: 'pr.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] },
  },
}

export const reviewMeasures: Measure[] = [
  m('reviews', 'count', 'reviews', 'COUNT(*)', 'count', 'created'),
  m('reviews', 'rating', 'reviews', 'AVG(pr.rating)', 'rating', 'created'),
  m('reviews', 'five_star_share', 'reviews', '(COUNT(*) FILTER (WHERE pr.rating = 5))::numeric / NULLIF(COUNT(*), 0)', 'pct', 'created'),
  m('reviews', 'low_rated', 'reviews', 'COUNT(*) FILTER (WHERE pr.rating <= 2)', 'count', 'created', { better: 'down' }),
  m('reviews', 'awaiting', 'reviews', 'COUNT(*) FILTER (WHERE pr.is_approved IS NOT TRUE)', 'count', null, { better: 'down' }),
]

export const subscriptionsCube: Cube = {
  id: 'subscriptions',
  scope: 'subscriptions:read',
  from: 'subscriptions s',
  time: { created: { sql: 's.created_at', type: 'ts' }, cancelled: { sql: 's.cancelled_at', type: 'ts' } },
  joins: { p: 'LEFT JOIN products p ON p.id = s.product_id' },
  dims: {
    status: { sql: `COALESCE(s.status, 'created')`, kind: 'text', label: 'subscriptionStatus' },
    interval: { sql: `COALESCE(NULLIF(s."interval", ''), NULLIF(s.period, ''), '-')`, kind: 'text', label: 'interval' },
    product: { sql: 's.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] },
    provider: { sql: `COALESCE(NULLIF(s.billing_provider, ''), 'razorpay')`, kind: 'text', label: 'gateway' },
  },
}

export const subscriptionMeasures: Measure[] = [
  m('subscriptions', 'new', 'subscriptions', 'COUNT(*)', 'count', 'created'),
  m('subscriptions', 'active', 'subscriptions', `COUNT(*) FILTER (WHERE s.status = 'active')`, 'count', null),
  m('subscriptions', 'cancelled', 'subscriptions', 'COUNT(*)', 'count', 'cancelled', { better: 'down' }),
  m(
    'subscriptions',
    'active_value',
    'subscriptions',
    `COALESCE(SUM(COALESCE(s.unit_price_paise, 0) * COALESCE(s.quantity, 1) / 100.0) FILTER (WHERE s.status = 'active'), 0)`,
    'money',
    null
  ),
]
