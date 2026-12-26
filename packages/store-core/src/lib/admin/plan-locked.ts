import { ADMIN_NAV } from '@/lib/admin/nav'
import { ADMIN_SCOPES } from '@/lib/auth/scopes'
import { sharedRouteSpecs } from '@/lib/marketplace/channels'

// Copy for the plan-locked screen (components/admin/plan-locked): what a page does, keyed by its scope's family.

const ADS = ['Connect your ad account and see spend, clicks and sales in the admin', 'Change campaigns, budgets and keywords without leaving the store']
const CHANNELS = ['List your catalogue on the marketplace from the admin', 'Push price and stock to the marketplace', 'Bring marketplace orders into your Orders list']
const BENEFITS: Record<string, string[]> = {
  mailer: ['Email campaigns to your customers, sent now or scheduled', 'Preview who a campaign reaches before it goes out'],
  templates: ['Email, SMS and WhatsApp message templates in one library', 'Submit WhatsApp templates for approval'],
  campaigns: ['Automated campaigns, loyalty and referral programs', 'Reach customers by email, SMS and WhatsApp'],
  social: ['Write, schedule and publish posts to your social accounts', 'A calendar, insights and a social inbox'],
  coupons: ['Discount coupons and bank offers at checkout', 'Limit codes by product, customer, date or usage'],
  review_forms: ['Google review forms with an incentive for the customer', 'See every submission in one list'],
  google_ads: ADS,
  meta_ads: ADS,
  amazon_ads: ADS,
  flipkart_ads: ['Import your Flipkart Ads reports', 'See spend, sales, campaigns and products side by side'],
  myntra_ads: ['Import your Myntra Ads reports', 'See spend, sales, campaigns and products side by side'],
  ajio_ads: ['Import your AJIO Ads reports', 'See spend, sales, campaigns and products side by side'],
  merchant_sync: ['Sync your products to Google Merchant Center', 'Manage shipping settings, return policies and promotions there'],
  amazon: CHANNELS,
  flipkart: CHANNELS,
  myntra: CHANNELS,
  ajio: CHANNELS,
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, CHANNELS])),
  crm: ['A pipeline of deals and customer relationships your team shares'],
  tasks: ['Create, assign and complete team tasks and follow-ups'],
  returns: ['Approve, reject and refund return requests from one list'],
  replacements: ['Process replacement requests and issue the replacement order'],
  financial: ['Payables, receivables and profit and loss', 'Record payments and sync financial data'],
  inventory: ['Stock levels and every stock movement', 'Purchase orders and supplier records'],
  shelving: ['Shelves, bins and stock locations for your warehouse'],
  gst: ['GST reports, GSTR summaries and compliance tools'],
  catalog_enrichment: ['AI suggestions for product fields and descriptions', 'Enrich the catalogue in bulk'],
  agent: ['An AI assistant that does admin work when you ask', 'You approve the actions it proposes'],
  business_customers: ['Business partner accounts with approvals and discounts'],
  business_rfqs: ['Receive and answer requests for quotation from business buyers'],
  enquiries: ['Enquiries from IndiaMART, TradeIndia and JustDial come in by themselves', 'Turn one into a quotation or a reply with one press'],
  traffic: ['Storefront traffic and visitor analytics'],
}

/** Short benefit bullets for a scope's feature family; empty for pages without copy. */
export function lockedBenefits(scope: string): string[] {
  return BENEFITS[scope.split(':')[0]] ?? []
}

/** 'growth' becomes 'Growth'. */
export function humanisePlan(slug: string | null | undefined): string | null {
  if (!slug) return null
  const words = slug.replace(/[-_]+/g, ' ').trim()
  return words ? words.replace(/\b\w/g, c => c.toUpperCase()) : null
}

/** The page's sidebar label (longest matching nav route), else the scope's label without its (Read)/(Write) suffix. */
export function lockedFeatureName(pathname: string, scope: string): string {
  let best: { label: string; len: number } | null = null
  for (const l of ADMIN_NAV) {
    if (l.href === '/admin/settings') continue
    if ((pathname === l.href || pathname.startsWith(l.href + '/')) && (!best || l.href.length > best.len)) best = { label: l.label, len: l.href.length }
  }
  if (best) return best.label
  const label = ADMIN_SCOPES.find(s => s.key === scope)?.label ?? scope
  return label.replace(/\s*\((read|write)\)\s*$/i, '')
}

/** The store owner's plan page on ecom for this store. */
export function planUpgradeUrl(ecomBase: string, slug: string | null | undefined): string {
  return `${ecomBase}/dashboard/compute${slug ? `?tenant=${encodeURIComponent(slug)}` : ''}`
}
