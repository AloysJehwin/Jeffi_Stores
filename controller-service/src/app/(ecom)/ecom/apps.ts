export interface AppItem {
  slug: string
  icon: string
  /** The plan_features key that gates the app in the admin (lib/auth/scopes routes). None: not mapped, so no plan tag. */
  scope?: string
}

/** Text is in controller.ecom: apps.{groups,groupIntro}.<group>, and apps.items.<appKey(slug)>.{name,blurb,headline,step1…3,step1Text…3,feature1…4}. */
export interface AppGroup {
  group: string
  apps: AppItem[]
}

export const appKey = (slug: string) => slug.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

export const APP_GROUPS: AppGroup[] = [
  {
    group: 'catalogue',
    apps: [
      { slug: 'products', icon: 'Package', scope: 'products:read' },
      { slug: 'categories', icon: 'FolderTree', scope: 'categories:read' },
      { slug: 'brands', icon: 'Award', scope: 'brands:read' },
      { slug: 'enrichment', icon: 'Sparkles', scope: 'catalog_enrichment:read' },
      { slug: 'data-source', icon: 'FileSpreadsheet', scope: 'products:read' },
      { slug: 'barcodes', icon: 'ScanBarcode', scope: 'products:read' },
      { slug: 'drive', icon: 'HardDrive', scope: 'drive:read' },
      { slug: 'controls', icon: 'SlidersHorizontal', scope: 'controls:read' },
    ],
  },
  {
    group: 'stock',
    apps: [
      { slug: 'inventory', icon: 'Boxes', scope: 'inventory:read' },
      { slug: 'suppliers', icon: 'Warehouse', scope: 'inventory:read' },
      { slug: 'purchase-orders', icon: 'ClipboardList', scope: 'inventory:read' },
      { slug: 'warehouses', icon: 'Container', scope: 'warehouses:read' },
      { slug: 'shelving', icon: 'Library', scope: 'shelving:read' },
    ],
  },
  {
    group: 'sales',
    apps: [
      { slug: 'orders', icon: 'ShoppingCart', scope: 'orders:read' },
      { slug: 'cash-sale', icon: 'Store', scope: 'invoices:read' },
      { slug: 'invoices', icon: 'Receipt', scope: 'invoices:read' },
      { slug: 'quotations', icon: 'FileSignature', scope: 'quotations:read' },
      { slug: 'subscriptions', icon: 'Repeat', scope: 'subscriptions:read' },
      { slug: 'coupons', icon: 'TicketPercent', scope: 'coupons:read' },
      { slug: 'reviews', icon: 'Star', scope: 'reviews:read' },
    ],
  },
  {
    group: 'fulfilment',
    apps: [
      { slug: 'delivery', icon: 'Truck', scope: 'delhivery:read' },
      { slug: 'packing-station', icon: 'PackageCheck', scope: 'packing:read' },
      { slug: 'packing-slips', icon: 'ScrollText', scope: 'packing_slips:read' },
      { slug: 'labels', icon: 'Barcode', scope: 'labels:read' },
      { slug: 'quickscan', icon: 'ScanLine', scope: 'quick_scan:read' },
      { slug: 'returns', icon: 'Undo2', scope: 'returns:read' },
    ],
  },
  {
    group: 'finance',
    apps: [
      { slug: 'gst', icon: 'FileText', scope: 'gst:read' },
      { slug: 'payments', icon: 'CreditCard' },
      { slug: 'financial', icon: 'LineChart', scope: 'financial:read' },
      { slug: 'payouts', icon: 'Banknote', scope: 'financial:read' },
    ],
  },
  {
    group: 'marketing',
    apps: [
      { slug: 'campaigns', icon: 'Megaphone', scope: 'campaigns:read' },
      { slug: 'mailer', icon: 'Mail', scope: 'mailer:read' },
      { slug: 'social', icon: 'Share2', scope: 'social:read' },
      { slug: 'offers', icon: 'BadgePercent', scope: 'coupons:read' },
      { slug: 'programs', icon: 'Gift', scope: 'campaigns:read' },
      { slug: 'templates', icon: 'LayoutTemplate', scope: 'templates:read' },
      { slug: 'review-forms', icon: 'ClipboardCheck', scope: 'review_forms:read' },
    ],
  },
  {
    group: 'conversations',
    apps: [
      { slug: 'support', icon: 'LifeBuoy', scope: 'customers:read' },
      { slug: 'whatsapp', icon: 'MessageCircle', scope: 'whatsapp:read' },
      { slug: 'team-hub', icon: 'MessagesSquare', scope: 'team_hub:read' },
    ],
  },
  {
    group: 'channels',
    apps: [
      { slug: 'marketplaces', icon: 'Globe', scope: 'amazon:read' },
      { slug: 'brand-approvals', icon: 'BadgeCheck', scope: 'amazon:read' },
      { slug: 'field-maps', icon: 'Columns3', scope: 'amazon:read' },
      { slug: 'google-merchant', icon: 'ShoppingBag', scope: 'merchant_sync:read' },
      { slug: 'google-ads', icon: 'Target', scope: 'google_ads:read' },
      { slug: 'meta-ads', icon: 'Radio', scope: 'meta_ads:read' },
      { slug: 'marketplace-ads', icon: 'TrendingUp', scope: 'amazon_ads:read' },
    ],
  },
  {
    group: 'b2b',
    apps: [
      { slug: 'business', icon: 'Building2', scope: 'business_customers:read' },
      { slug: 'rfqs', icon: 'Handshake', scope: 'business_rfqs:read' },
      { slug: 'b2b-pricing', icon: 'Tags', scope: 'business_customers:read' },
    ],
  },
  {
    group: 'growth',
    apps: [
      { slug: 'crm', icon: 'Users', scope: 'crm:read' },
      { slug: 'tasks', icon: 'ListChecks', scope: 'tasks:read' },
      { slug: 'dashboard', icon: 'LayoutDashboard', scope: 'dashboard:read' },
      { slug: 'agent', icon: 'Bot', scope: 'agent:read' },
      { slug: 'team', icon: 'UserCog', scope: 'settings:read' },
      { slug: 'mobile-admin', icon: 'Smartphone' },
      { slug: 'site-builder', icon: 'PanelsTopLeft', scope: 'settings:write' },
      { slug: 'traffic', icon: 'Activity', scope: 'traffic:read' },
    ],
  },
]

export type ResolvedApp = AppItem & { group: string }

export function findApp(slug: string): ResolvedApp | undefined {
  for (const g of APP_GROUPS) {
    const app = g.apps.find(a => a.slug === slug)
    if (app) return { ...app, group: g.group }
  }
  return undefined
}

/** slug → the lowest plan that has each app's scope ("Grow+", or the top plan's bare name). Apps on the lowest plan, or with no scope, get none. */
export function appPlanTags(plans: { slug: string; name: string; tier: number }[], matrix: Record<string, Set<string>>): Record<string, string> {
  const ordered = [...plans].sort((a, b) => a.tier - b.tier)
  const tags: Record<string, string> = {}
  for (const g of APP_GROUPS) {
    for (const a of g.apps) {
      if (!a.scope) continue
      const i = ordered.findIndex(p => matrix[p.slug]?.has(a.scope!))
      if (i <= 0) continue
      tags[a.slug] = i === ordered.length - 1 ? ordered[i].name : `${ordered[i].name}+`
    }
  }
  return tags
}

export const APP_COUNT = APP_GROUPS.reduce((n, g) => n + g.apps.length, 0)

/** The rest of the app's group first, then the groups after it, wrapping round. */
export function relatedApps(slug: string, limit = 10): ResolvedApp[] {
  const all: ResolvedApp[] = APP_GROUPS.flatMap(g => g.apps.map(a => ({ ...a, group: g.group })))
  const start = all.findIndex(a => a.group === findApp(slug)?.group)
  if (start < 0) return []
  return [...all.slice(start), ...all.slice(0, start)].filter(a => a.slug !== slug).slice(0, limit)
}

/** Every plan in tier order, with whether it has the app's scope. Empty when the app has no scope or no plan has it. */
export function appPlans<P extends { slug: string; tier: number }>(scope: string | undefined, plans: P[], matrix: Record<string, Set<string>>): (P & { included: boolean })[] {
  if (!scope) return []
  const rows = [...plans].sort((a, b) => a.tier - b.tier).map(p => ({ ...p, included: !!matrix[p.slug]?.has(scope) }))
  return rows.some(r => r.included) ? rows : []
}
