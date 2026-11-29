import type { AdminPageTab } from './types'

// URL-addressable tabs per admin page, keyed by the un-prefixed page path. `id` is what the page reads from the
// URL (?tab= unless `href` says otherwise); a default tab omits `href` only where ?tab=<id> still resolves to it.
// Consoles that show tabs only once an integration is connected (amazon, amazon-ads, google-ads, meta-ads, merchant)
// and channel tabs gated by a Site Controls flag (messaging-templates) are left in; the page handles the empty state.

const overview = (): AdminPageTab => ({ id: 'overview', label: 'Overview', keywords: ['summary', 'kpi'] })
const drafts = (label = 'Drafts'): AdminPageTab => ({ id: 'drafts', label, keywords: ['unsaved', 'pending'] })
const list = (label: string): AdminPageTab => ({ id: 'list', label })

// Overview / list (/ drafts) pages that share the same tab strip.
const overviewList = (listLabel: string): AdminPageTab[] => [overview(), list(listLabel)]
const overviewListDrafts = (listLabel: string, draftsLabel?: string): AdminPageTab[] => [
  overview(),
  list(listLabel),
  drafts(draftsLabel),
]

// Myntra / AJIO / Flipkart console (MarketplaceConsole).
const marketplaceTabs = (): AdminPageTab[] => [
  overview(),
  { id: 'orders', label: 'Orders' },
  { id: 'returns', label: 'Returns' },
  { id: 'listings', label: 'Listings', keywords: ['mapping', 'catalogue'] },
  { id: 'brands', label: 'Brands', keywords: ['approval'] },
  { id: 'inventory', label: 'Inventory', keywords: ['stock'] },
  { id: 'settlements', label: 'Settlements', keywords: ['payouts'] },
  { id: 'alerts', label: 'Alerts' },
  { id: 'changes', label: 'Changes', keywords: ['history', 'audit'] },
  { id: 'runs', label: 'Runs', keywords: ['jobs', 'cron'] },
]

// Myntra / AJIO / Flipkart ads console (MarketplaceAdsConsole).
const marketplaceAdsTabs = (): AdminPageTab[] => [
  overview(),
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'products', label: 'Products' },
  { id: 'import', label: 'Import', keywords: ['upload', 'report'] },
  { id: 'alerts', label: 'Alerts' },
]

export const PAGE_TABS: Record<string, AdminPageTab[]> = {
  '/admin/traffic': [
    overview(),
    { id: 'acquisition', label: 'Acquisition', keywords: ['sources', 'referrers', 'channels'] },
    { id: 'behaviour', label: 'Behaviour', keywords: ['behavior', 'pages'] },
    { id: 'funnel', label: 'Funnel', keywords: ['conversion', 'checkout'] },
    { id: 'products', label: 'Products' },
    { id: 'search', label: 'Search', keywords: ['queries'] },
    { id: 'audience', label: 'Audience', keywords: ['devices', 'geography', 'visitors'] },
    { id: 'realtime', label: 'Real-time', keywords: ['live', 'now'] },
  ],

  '/admin/orders': [
    overview(),
    list('All orders'),
    {
      id: 'marketplace',
      label: 'Marketplace',
      anyScope: ['amazon:read', 'flipkart:read', 'myntra:read', 'ajio:read'],
      keywords: ['amazon', 'flipkart', 'myntra', 'ajio'],
    },
  ],

  '/admin/offers': [
    overview(),
    { id: 'bank', label: 'Bank Offers', keywords: ['card', 'emi', 'cashback'] },
    { id: 'offers', label: 'Offers', keywords: ['deals', 'discounts'] },
    drafts(),
  ],

  '/admin/tasks': overviewList('Tasks'),

  '/admin/gst': [
    { id: 'gstr1', label: 'GSTR-1', keywords: ['gstr1', 'returns', 'outward'] },
    { id: 'gstr3b', label: 'GSTR-3B', keywords: ['gstr3b', 'returns', 'summary'] },
    { id: 'irn', label: 'e-Invoice / IRN', keywords: ['einvoice', 'irn'] },
    { id: 'itc', label: 'ITC Ledger', keywords: ['input tax credit'] },
  ],

  '/admin/replacements': overviewList('Replacement requests'),
  '/admin/returns': overviewList('Return requests'),

  '/admin/purchase-orders': [overview(), { id: 'orders', label: 'Purchase orders', keywords: ['po'] }, drafts()],

  '/admin/amazon': [
    overview(),
    { id: 'sales', label: 'Sales & payouts', keywords: ['revenue', 'settlements'] },
    { id: 'orders', label: 'Orders & stock' },
    { id: 'listings', label: 'Listings & push', keywords: ['catalogue', 'sync'] },
    { id: 'suppressed', label: 'Suppressed', keywords: ['inactive', 'blocked'] },
    { id: 'buybox', label: 'Buy Box & pricing', keywords: ['buybox', 'offers'] },
    { id: 'fees', label: 'Fees & margin', keywords: ['commission'] },
    { id: 'repricer', label: 'Repricer', keywords: ['pricing'] },
    { id: 'alerts', label: 'Alerts' },
    { id: 'changes', label: 'Change history', keywords: ['audit'] },
    { id: 'runs', label: 'Job runs', keywords: ['cron'] },
  ],

  '/admin/packing-slips': [overview(), { id: 'slips', label: 'Packing slips' }],

  '/admin/suppliers': [overview(), { id: 'suppliers', label: 'Suppliers', keywords: ['vendors'] }, drafts()],

  '/admin/financial': [
    overview(),
    { id: 'receivables', label: 'Receivables', keywords: ['outstanding', 'owed'] },
    { id: 'payables', label: 'Payables', keywords: ['bills', 'dues'] },
    { id: 'transactions', label: 'Transactions', keywords: ['ledger'] },
    { id: 'pl', label: 'P&L', keywords: ['profit', 'loss', 'pnl'] },
    { id: 'cashflow', label: 'Cashflow', keywords: ['cash flow'] },
    { id: 'cod_remittance', label: 'COD Remittance', keywords: ['cod', 'cash on delivery'] },
    // Shown only when the store's Razorpay account is a route or own-key account.
    { id: 'razorpay', label: 'Razorpay settlements', keywords: ['payouts', 'route'] },
    { id: 'marketplaces', label: 'Marketplaces', keywords: ['settlements'] },
    { id: 'disputes', label: 'Disputes', keywords: ['chargebacks'] },
    { id: 'messaging', label: 'Messaging', keywords: ['sms', 'whatsapp', 'spend'] },
    { id: 'ai_costs', label: 'AI costs', keywords: ['ai spend', 'credits'] },
  ],

  '/admin/invoices': overviewListDrafts('Invoices'),
  '/admin/quotations': overviewListDrafts('Quotations'),

  '/admin/delhivery': [overview(), { id: 'pickups', label: 'Pickup requests' }],

  '/admin/google-ads': [
    overview(),
    { id: 'campaigns', label: 'Campaigns' },
    { id: 'adgroups', label: 'Ad groups & ads', keywords: ['ads'] },
    { id: 'keywords', label: 'Keywords & search terms', keywords: ['search terms'] },
    { id: 'products', label: 'Products', keywords: ['shopping'] },
    { id: 'locations', label: 'Locations', keywords: ['geo'] },
    { id: 'recommendations', label: 'Recommendations' },
    { id: 'changes', label: 'Change history', keywords: ['audit'] },
    { id: 'conversions', label: 'Conversions' },
    { id: 'experiments', label: 'Experiments' },
    { id: 'audiences', label: 'Audiences' },
    { id: 'sync', label: 'Sync status' },
    drafts(),
  ],

  '/admin/cash-sale': [
    { id: 'list', label: 'New sale', keywords: ['pos', 'walk-in'] },
    drafts('Held bills'),
    overview(),
  ],

  // The generator owns ?tab (product / batch / serial); the page switch is ?view.
  '/admin/labels': [
    { id: 'overview', label: 'Overview', href: '/admin/labels?view=overview' },
    { id: 'labels', label: 'Label generator', href: '/admin/labels?view=labels', keywords: ['barcode', 'qr', 'print'] },
    { id: 'product', label: 'Product', href: '/admin/labels?tab=product' },
    { id: 'batch', label: 'Batch product', href: '/admin/labels?tab=batch' },
    { id: 'serial', label: 'Serial product', href: '/admin/labels?tab=serial' },
  ],

  '/admin/scan': [{ id: 'scan', label: 'Scanner', keywords: ['quickscan', 'qr'] }, overview()],

  '/admin/amazon-ads': [
    overview(),
    { id: 'campaigns', label: 'Campaigns' },
    { id: 'keywords', label: 'Keywords' },
    { id: 'searchterms', label: 'Search terms' },
    { id: 'products', label: 'Products' },
    { id: 'alerts', label: 'Alerts' },
    { id: 'changes', label: 'Change history', keywords: ['audit'] },
    { id: 'runs', label: 'Job runs', keywords: ['cron'] },
  ],

  // ShelvingTabs owns ?view; the locations / labels switch inside it is ?tab.
  '/admin/shelving': [
    { id: 'overview', label: 'Overview', href: '/admin/shelving?view=overview' },
    { id: 'locations', label: 'Locations', href: '/admin/shelving?tab=locations', keywords: ['warehouse', 'bins', 'racks'] },
    { id: 'labels', label: 'Labels', href: '/admin/shelving?tab=labels', keywords: ['barcode', 'print'] },
  ],

  '/admin/subscriptions': overviewList('Subscriptions'),

  '/admin/data-source': [
    overview(),
    { id: 'import', label: 'Import file', keywords: ['upload', 'excel', 'csv'] },
    { id: 'google_sheet', label: 'Google Sheet', keywords: ['sheets', 'sync'] },
    { id: 'history', label: 'History', keywords: ['imports'] },
  ],

  // The audit page (a Settings hub tab) redirects into the hub for admins with settings:read, keeping these params.
  '/admin/audit': [
    { id: 'overview', label: 'Overview', href: '/admin/audit?view=overview' },
    { id: 'audit', label: 'Audit Events', href: '/admin/audit?tab=audit&view=list', keywords: ['activity', 'changes'] },
    { id: 'mail_log', label: 'Mail Log', href: '/admin/audit?tab=mail_log&view=list', keywords: ['email log', 'sent emails'] },
    { id: 'sms_log', label: 'SMS Log', href: '/admin/audit?tab=sms_log&view=list', keywords: ['text messages'] },
    { id: 'whatsapp_log', label: 'WhatsApp Log', href: '/admin/audit?tab=whatsapp_log&view=list', keywords: ['wa log'] },
    { id: 'cron', label: 'Cron Jobs', href: '/admin/audit?tab=cron&view=list', keywords: ['scheduled', 'jobs'] },
  ],

  // Also a Settings hub tab; ?view picks Overview / Members.
  '/admin/team': [
    { id: 'overview', label: 'Overview', href: '/admin/team?view=overview' },
    { id: 'list', label: 'Members', href: '/admin/team?view=list', keywords: ['staff', 'admins', 'users'] },
  ],

  '/admin/inventory': [
    overview(),
    { id: 'ledger', label: 'Stock ledger', keywords: ['movements', 'stock'] },
    { id: 'valuation', label: 'Valuation', keywords: ['stock value'] },
  ],

  // ?channel= picks the tab; sms and whatsapp show only when Site Controls leaves that channel on.
  '/admin/marketing/messaging-templates': [
    { id: 'email', label: 'Email', href: '/admin/marketing/messaging-templates?channel=email' },
    { id: 'sms', label: 'SMS', href: '/admin/marketing/messaging-templates?channel=sms' },
    { id: 'whatsapp', label: 'WhatsApp', href: '/admin/marketing/messaging-templates?channel=whatsapp' },
  ],

  '/admin/social-posts': [
    { id: 'calendar', label: 'Calendar', keywords: ['schedule'] },
    { id: 'compose', label: 'Compose', scope: 'social:write', keywords: ['new post', 'publish'] },
    // Shown with social:approve, or to anyone while posts await approval.
    { id: 'approvals', label: 'Approvals', keywords: ['pending'] },
    { id: 'inbox', label: 'Inbox', keywords: ['comments', 'messages'] },
    { id: 'insights', label: 'Insights', keywords: ['analytics'] },
    { id: 'accounts', label: 'Accounts', keywords: ['connections', 'networks'] },
    { id: 'library', label: 'Library', keywords: ['media'] },
    { id: 'alerts', label: 'Alerts and history', keywords: ['failed'] },
  ],

  '/admin/meta-ads': [
    overview(),
    { id: 'campaigns', label: 'Campaigns' },
    { id: 'adsets', label: 'Ad sets' },
    { id: 'ads', label: 'Ads' },
    { id: 'breakdowns', label: 'Audience & placement', keywords: ['audience', 'placements'] },
    { id: 'capi', label: 'Conversions API', keywords: ['capi', 'pixel'] },
    { id: 'brands', label: 'Catalogue brands', keywords: ['catalog'] },
    { id: 'alerts', label: 'Alerts' },
    { id: 'changes', label: 'Change history', keywords: ['audit'] },
    { id: 'runs', label: 'Job runs', keywords: ['cron'] },
  ],

  '/admin/merchant': [
    overview(),
    { id: 'products', label: 'Products & sync', keywords: ['feed'] },
    { id: 'issues', label: 'Issues', keywords: ['disapproved', 'errors'] },
    { id: 'performance', label: 'Performance', keywords: ['clicks', 'impressions'] },
    { id: 'competitiveness', label: 'Price competitiveness', keywords: ['benchmark'] },
    { id: 'insights', label: 'Price insights', keywords: ['suggested price'] },
    { id: 'bestsellers', label: 'Best sellers', keywords: ['top products'] },
    { id: 'promotions', label: 'Promotions' },
    { id: 'shipping', label: 'Shipping & returns' },
    { id: 'account', label: 'Account' },
    { id: 'alerts', label: 'Alerts' },
    { id: 'changes', label: 'Change history', keywords: ['audit'] },
    { id: 'runs', label: 'Job runs', keywords: ['cron'] },
  ],

  '/admin/reviews': overviewList('Reviews'),

  '/admin/myntra': marketplaceTabs(),
  '/admin/ajio': marketplaceTabs(),
  '/admin/flipkart': marketplaceTabs(),
  '/admin/myntra-ads': marketplaceAdsTabs(),
  '/admin/ajio-ads': marketplaceAdsTabs(),
  '/admin/flipkart-ads': marketplaceAdsTabs(),

  '/admin/products': overviewListDrafts('Products'),
  '/admin/brands': overviewListDrafts('Brands'),
  '/admin/categories': overviewListDrafts('Categories'),
  '/admin/coupons': overviewListDrafts('Coupons'),
  '/admin/review-forms': overviewListDrafts('Forms'),
  '/admin/marketing/messaging': overviewListDrafts('Messages'),

  '/admin/customers': overviewList('Customers'),
  '/admin/business/customers': overviewList('All accounts'),
  '/admin/business/rfqs': overviewListDrafts('All RFQs', 'Draft replies'),

  '/admin/campaigns': [
    overview(),
    list('Campaigns'),
    { id: 'scenarios', label: 'Scenarios', keywords: ['triggers', 'automation'] },
    drafts(),
  ],

  '/admin/catalog-enrichment': [
    overview(),
    list('Suggestions'),
    { id: 'entities', label: 'Brands & categories' },
  ],

  '/admin/inflation': overviewList('Apply and history'),

  '/admin/customer-programs': [
    overview(),
    { id: 'loyalty', label: 'Loyalty', keywords: ['points', 'tiers', 'rewards'] },
    { id: 'referrals', label: 'Refer & Earn', keywords: ['referral'] },
    { id: 'birthday', label: 'Birthday rewards', keywords: ['birthdays'] },
  ],

  '/admin/settings/site-controls': [
    { id: 'store', label: 'Store', keywords: ['branding', 'contact', 'logo'] },
    { id: 'payments', label: 'Payments & tax', keywords: ['gst', 'razorpay', 'cod'] },
    { id: 'orders', label: 'Orders & delivery', keywords: ['shipping', 'delivery', 'returns'] },
    { id: 'notifications', label: 'Notifications', scope: 'crm:read', keywords: ['sms', 'whatsapp', 'push', 'otp'] },
    { id: 'customers', label: 'Customers', keywords: ['tags', 'accounts'] },
    { id: 'storefront', label: 'Storefront', keywords: ['theme', 'catalogue', 'reviews'] },
    { id: 'sign-in', label: 'Sign-in methods', keywords: ['login', 'google', 'otp'] },
    { id: 'daily-email', label: 'Daily email', keywords: ['digest', 'report'] },
    { id: 'ai', label: 'AI & shortcuts', keywords: ['assistant', 'keyboard', 'hotkeys'] },
  ],

  // Page (?page=) and audience (?audience=) switches of the homepage editor; drafts is ?view=drafts.
  '/admin/settings/homepage': [
    { id: 'home', label: 'Home', href: '/admin/settings/homepage', keywords: ['hero', 'sections'] },
    { id: 'drafts', label: 'Drafts', href: '/admin/settings/homepage?view=drafts', keywords: ['unsaved', 'pending'] },
    { id: 'products', label: 'All products', href: '/admin/settings/homepage?page=products' },
    { id: 'category', label: 'Category pages', href: '/admin/settings/homepage?page=category' },
    { id: 'brand', label: 'Brand pages', href: '/admin/settings/homepage?page=brand' },
    // Needs a plan with the business homepage.
    { id: 'business', label: 'Business homepage', href: '/admin/settings/homepage?audience=business', keywords: ['b2b'] },
  ],

  // Control plane (controller-service).
  '/admin/ecom/customers': overviewList('All customers'),
  '/admin/ecom/store-status': overviewList('All stores'),
  '/admin/ecom/instances': overviewList('All instances'),
  '/admin/ecom/billing': overviewList('All stores'),
  '/admin/ecom/configuration': [
    { id: 'pricing', label: 'Server pricing', keywords: ['ec2', 'rds', 'compute'] },
    { id: 'messaging', label: 'SMS & WhatsApp add-on', keywords: ['sms', 'whatsapp'] },
    { id: 'message-pricing', label: 'Message pricing', keywords: ['sms rates', 'whatsapp rates'] },
    { id: 'overrides', label: 'Provider overrides', keywords: ['providers'] },
  ],
  '/admin/ecom/outreach': [
    { id: 'program', label: 'Program', keywords: ['calls', 'campaign'] },
    { id: 'lists', label: 'Lists' },
    { id: 'skills', label: 'Agents', keywords: ['skills', 'ai caller'] },
    { id: 'contacts', label: 'Contacts', keywords: ['leads', 'prospects'] },
    { id: 'suppressions', label: 'Suppressions', keywords: ['dnd', 'opt out'] },
  ],
}

// Skipped, no URL param for the tab: setup (Store / Platform, local state), agent (Chat / Slash / Tools / Overview,
// local state). Skipped, not tabs: settings/site-builder (two separate pages), the Settings hub (settings-hub.ts).
