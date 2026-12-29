// Cache-Control the apps add through next.config headers(). These win over what a route sets itself, so a streamed
// route needs its own rule here (no-transform, or compression holds its events back); a test checks that.
// The CDN side: infra/docs/plans/infra/CACHING.md.

const NO_STORE = 'private, no-store'
const NO_STORE_STREAM = 'private, no-store, no-transform'

// Storefront API areas that answer per visitor. support/attachments keeps its own short private cache.
const STORE_PRIVATE_AREAS = [
  'account', 'ai-cart-insight', 'ai-recap', 'auth', 'business', 'cart', 'checkout', 'coupons', 'customer-agent',
  'customers', 'forms', 'orders', 'payments', 'razorpay', 'recommendations', 'referrals', 'rewards', 'staff',
  'subscriptions', 'support/sessions', 'track', 'transactions', 'upload', 'user', 'wishlist',
]

const PRIVATE = {
  admin: ['/api/:path*'],
  business: ['/api/:path*'],
  controller: ['/api/:path*'],
  storefront: STORE_PRIVATE_AREAS.map(area => `/api/${area}/:path*`),
}

// Listed after PRIVATE, so these win.
const STREAMS = {
  admin: ['/api/admin/events', '/api/admin/agent/chat', '/api/admin/support/stream', '/api/admin/whatsapp/stream'],
  controller: ['/api/ecom/onboard/:path*', '/api/controller/team-hub/events', '/api/controller/agent/chat', '/api/controller/live'],
  storefront: ['/api/support/sessions/:sessionId/stream'],
}

// Anonymous storefront pages a CDN may keep. Only when the build sets CDN_PUBLIC_PAGES=1, because the CDN must
// first key on the host, the query string, these cookies, the RSC header and the device class.
const PUBLIC_PAGES = [
  '/', '/products', '/products/:slug', '/categories', '/categories/:slug', '/brands', '/brands/:slug',
  '/about', '/contact', '/return-policy', '/legal', '/legal/:slug', '/p/:slug',
]
const SESSION_COOKIES = ['user_sid', 'business_sid', 'session_id', 'admin_sid', 'staff_sid', 'owner_sid', 'controller_sid']
// Hosts this app also answers that are not a store's shop.
const NOT_SHOP_HOSTS = [
  { type: 'host', value: '(admin|ecom|business|invoice|quotation|purchaseorder|forms|vault|certportal|certificate|controller|public)([.-].*)?' },
  { type: 'host', value: '.*\\.business\\..*' },
]
const ANONYMOUS = [
  ...SESSION_COOKIES.map(key => ({ type: 'cookie', key })),
  { type: 'header', key: 'rsc' },
  { type: 'query', key: 'preview' },
  ...NOT_SHOP_HOSTS,
]
const PAGE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300'
const FEED = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'

const rule = (source, value, extra) => ({ source, ...extra, headers: [{ key: 'Cache-Control', value }] })

/** @param {string} app @param {Record<string, string | undefined>} [env] */
function cacheHeaders(app, env = process.env) {
  const rules = [
    ...(PRIVATE[app] || []).map(source => rule(source, NO_STORE)),
    ...(STREAMS[app] || []).map(source => rule(source, NO_STORE_STREAM)),
  ]
  if (app !== 'storefront' || env.CDN_PUBLIC_PAGES !== '1') return rules
  return [
    ...rules,
    // The page differs between phones and desktops.
    ...PUBLIC_PAGES.map(source => ({
      source,
      missing: ANONYMOUS,
      headers: [{ key: 'Cache-Control', value: PAGE }, { key: 'Vary', value: 'User-Agent' }],
    })),
    ...['/robots.txt', '/sitemap.xml'].map(source => rule(source, FEED, { missing: NOT_SHOP_HOSTS })),
  ]
}

module.exports = { cacheHeaders, SESSION_COOKIES, PUBLIC_PAGES }
