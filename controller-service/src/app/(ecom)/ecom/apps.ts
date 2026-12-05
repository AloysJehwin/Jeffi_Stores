export interface AppItem {
  slug: string
  icon: string
  /** The plan_features key that gates the app in the admin (lib/auth/scopes routes). None: not mapped, so no plan tag. */
  scope?: string
}

/** Text is in controller.ecom: apps.groups.<group>, and apps.items.<appKey(slug)>.{name,blurb}. */
export interface AppGroup {
  group: string
  apps: AppItem[]
}

export const appKey = (slug: string) => slug.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

export const APP_GROUPS: AppGroup[] = [
  {
    group: 'catalogue',
    apps: [
      {
        slug: 'products',
        icon: 'Package',
        scope: 'products:read',
      },
      {
        slug: 'categories',
        icon: 'FolderTree',
        scope: 'categories:read',
      },
      {
        slug: 'inventory',
        icon: 'Boxes',
        scope: 'inventory:read',
      },
      {
        slug: 'suppliers',
        icon: 'Warehouse',
        scope: 'inventory:read',
      },
      {
        slug: 'enrichment',
        icon: 'Sparkles',
        scope: 'catalog_enrichment:read',
      },
    ],
  },
  {
    group: 'sales',
    apps: [
      { slug: 'orders', icon: 'ShoppingCart', scope: 'orders:read' },
      { slug: 'cash-sale', icon: 'Store', scope: 'invoices:read' },
      { slug: 'quotations', icon: 'FileSignature', scope: 'quotations:read' },
      {
        slug: 'coupons',
        icon: 'TicketPercent',
        scope: 'coupons:read',
      },
      { slug: 'reviews', icon: 'Star', scope: 'reviews:read' },
    ],
  },
  {
    group: 'fulfilment',
    apps: [
      { slug: 'delivery', icon: 'Truck', scope: 'delhivery:read' },
      { slug: 'packing-slips', icon: 'ScrollText', scope: 'packing_slips:read' },
      { slug: 'labels', icon: 'Barcode', scope: 'labels:read' },
      { slug: 'returns', icon: 'Undo2', scope: 'returns:read' },
    ],
  },
  {
    group: 'finance',
    apps: [
      { slug: 'gst', icon: 'FileText', scope: 'gst:read' },
      {
        slug: 'payments',
        icon: 'CreditCard',
      },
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
      {
        slug: 'dashboard',
        icon: 'LayoutDashboard',
        scope: 'dashboard:read',
      },
      { slug: 'agent', icon: 'Bot', scope: 'agent:read' },
      { slug: 'team', icon: 'UserCog', scope: 'settings:read' },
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
