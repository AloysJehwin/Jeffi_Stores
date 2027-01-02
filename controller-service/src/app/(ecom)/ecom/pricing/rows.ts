// COMPARISON_ROWS is English data (tenant-registry): shown translated by its wording, as written when a row is new.
type T = (key: any) => string

// i18n-keys: controller.ecom.pricing.rows.*
const ROWS: Record<string, string> = {
  'Full storefront (catalogue, cart, checkout)': 'fullStorefront',
  'Wishlist & product compare': 'wishlist',
  'Cash on delivery': 'cod',
  'Products & categories': 'products',
  Brands: 'brands',
  'AI catalogue enrichment': 'enrichment',
  'Google/Amazon channel sync': 'channelSync',
  'Orders & fulfilment': 'orders',
  'Invoices & cash sale': 'invoices',
  Quotations: 'quotations',
  'Returns & replacements': 'returns',
  'CRM & tasks': 'crm',
  'Packing slips & labels': 'packingSlips',
  'Delhivery pickup scheduling': 'pickup',
  QuickScan: 'quickScan',
  'Inventory & purchase orders': 'inventory',
  'Warehouse shelving': 'shelving',
  'GST compliance & filing': 'gst',
  'Financial reports & payouts': 'reports',
  'Coupons & offers': 'coupons',
  'Product reviews': 'reviews',
  'Email mailer & campaigns': 'mailer',
  'Traffic analytics': 'traffic',
  'Google Ads reporting': 'adsReporting',
  'Google Ads campaign management': 'adsCampaigns',
  'AI assistant on Home: ask, and it does the work': 'assistant',
  'B2B partner portal & RFQs': 'b2b',
  'Home with the day’s alerts, figures & shortcuts': 'home',
  'Activity log': 'activity',
  'API access for your tools': 'apiAccess',
  'Site builder & store controls': 'siteBuilder',
  'Selling on Amazon, Flipkart, Myntra, AJIO, JioMart & eBay': 'marketplaces',
  'Media drive': 'drive',
  Subscriptions: 'subscriptions',
  'Packing station & package catalogue': 'packing',
  'Multiple warehouses & order routing': 'warehouses',
  'WhatsApp & support inbox': 'whatsapp',
  'Message templates': 'templates',
  'Review forms': 'reviewForms',
  'Meta Ads': 'metaAds',
  'Marketplace ads': 'marketplaceAds',
  'Team hub: chat, shared records & meetings': 'teamHub',
  'Marketplace field maps & brand approvals': 'fieldMaps',
  'Barcodes & GTIN sync from Amazon': 'gtinSync',
  'Shiprocket as a second carrier': 'shiprocket',
  'Meta Ads campaign management': 'metaAdsCampaigns',
}

// i18n-keys: controller.ecom.pricing.groups.*
const GROUPS: Record<string, string> = {
  Storefront: 'storefront',
  Catalogue: 'catalogue',
  Sales: 'sales',
  Fulfilment: 'fulfilment',
  Inventory: 'inventory',
  Finance: 'finance',
  Marketing: 'marketing',
  'AI & B2B': 'aiB2b',
  Platform: 'platform',
}

export const rowLabel = (t: T, label: string) => (ROWS[label] ? t(`pricing.rows.${ROWS[label]}`) : label)
export const groupLabel = (t: T, group: string) => (GROUPS[group] ? t(`pricing.groups.${GROUPS[group]}`) : group)
