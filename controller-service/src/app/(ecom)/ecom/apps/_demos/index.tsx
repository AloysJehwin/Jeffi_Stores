'use client'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'

// Holds the demo's height while its chunk loads.
function DemoSkeleton() {
  return (
    <div aria-hidden className="w-full">
      <div className="ecom-shimmer h-11 w-full rounded-full" />
      <div className="ecom-shimmer mt-3 h-[360px] w-full rounded-2xl sm:h-[576px] sm:rounded-2xl" />
      <div className="ecom-shimmer mt-4 h-11 w-full rounded-full" />
    </div>
  )
}

const lazy = (load: () => Promise<{ default: ComponentType }>) => dynamic(load, { ssr: false, loading: DemoSkeleton })

// slug → demo. Add a file in this folder + one line here to give an app its walkthrough.
const DEMOS: Record<string, ComponentType<{ channel?: string }>> = {
  products: lazy(() => import('./ProductsDemo')),
  categories: lazy(() => import('./CategoriesDemo')),
  inventory: lazy(() => import('./InventoryDemo')),
  suppliers: lazy(() => import('./SuppliersDemo')),
  enrichment: lazy(() => import('./EnrichmentDemo')),
  orders: lazy(() => import('./OrdersDemo')),
  'cash-sale': lazy(() => import('./CashSaleDemo')),
  quotations: lazy(() => import('./QuotationsDemo')),
  coupons: lazy(() => import('./CouponsDemo')),
  reviews: lazy(() => import('./ReviewsDemo')),
  delivery: lazy(() => import('./DeliveryDemo')),
  'packing-slips': lazy(() => import('./PackingSlipsDemo')),
  labels: lazy(() => import('./LabelsDemo')),
  returns: lazy(() => import('./ReturnsDemo')),
  gst: lazy(() => import('./GstDemo')),
  payments: lazy(() => import('./PaymentsDemo')),
  financial: lazy(() => import('./FinancialDemo')),
  payouts: lazy(() => import('./PayoutsDemo')),
  campaigns: lazy(() => import('./CampaignsDemo')),
  mailer: lazy(() => import('./MailerDemo')),
  social: lazy(() => import('./SocialDemo')),
  offers: lazy(() => import('./OffersDemo')),
  business: lazy(() => import('./BusinessDemo')),
  rfqs: lazy(() => import('./RfqsDemo')),
  'b2b-pricing': lazy(() => import('./B2bPricingDemo')),
  crm: lazy(() => import('./CrmDemo')),
  dashboard: lazy(() => import('./DashboardDemo')),
  agent: lazy(() => import('./AgentDemo')),
  team: lazy(() => import('./TeamDemo')),
  'mobile-admin': lazy(() => import('./MobileAdminDemo')),
  traffic: lazy(() => import('./TrafficDemo')),
  brands: lazy(() => import('./BrandsDemo')),
  'data-source': lazy(() => import('./DataSourceDemo')),
  barcodes: lazy(() => import('./BarcodesDemo')),
  drive: lazy(() => import('./DriveDemo')),
  'purchase-orders': lazy(() => import('./PurchaseOrdersDemo')),
  warehouses: lazy(() => import('./WarehousesDemo')),
  shelving: lazy(() => import('./ShelvingDemo')),
  invoices: lazy(() => import('./InvoicesDemo')),
  subscriptions: lazy(() => import('./SubscriptionsDemo')),
  'packing-station': lazy(() => import('./PackingStationDemo')),
  quickscan: lazy(() => import('./QuickscanDemo')),
  tasks: lazy(() => import('./TasksDemo')),
  controls: lazy(() => import('./ControlsDemo')),
  programs: lazy(() => import('./ProgramsDemo')),
  templates: lazy(() => import('./TemplatesDemo')),
  'review-forms': lazy(() => import('./ReviewFormsDemo')),
  support: lazy(() => import('./SupportDemo')),
  whatsapp: lazy(() => import('./WhatsappDemo')),
  'team-hub': lazy(() => import('./TeamHubDemo')),
  marketplaces: lazy(() => import('./MarketplacesDemo')),
  'brand-approvals': lazy(() => import('./BrandApprovalsDemo')),
  'field-maps': lazy(() => import('./FieldMapsDemo')),
  'google-merchant': lazy(() => import('./GoogleMerchantDemo')),
  'google-ads': lazy(() => import('./GoogleAdsDemo')),
  'meta-ads': lazy(() => import('./MetaAdsDemo')),
  'marketplace-ads': lazy(() => import('./MarketplaceAdsDemo')),
  'site-builder': lazy(() => import('./SiteBuilderDemo')),
  // No app of its own: the page /sell/profit.
  profit: lazy(() => import('./ProfitDemo')),
}

export function hasDemo(slug: string) {
  return slug in DEMOS
}

/** The app's walkthrough on a quiet ground. */
export default function AppDemo({ slug, channel }: { slug: string; channel?: string }) {
  const t = useTranslations('controller.ecom')
  const Demo = DEMOS[slug]
  return (
    <div className="org-mist rounded-2xl p-3 sm:p-6">
      {Demo
        ? <Demo channel={channel} />
        : <p className="text-sm text-foreground-secondary py-12 sm:py-20 text-center">{t('apps.kit.comingSoon')}</p>}
    </div>
  )
}
