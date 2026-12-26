// Page tours: a file per page group exporting AdminTour objects, listed in TOURS; engine: components/admin/tour/PageTour.tsx.
// - id: camelCase, unique; also the admin.tours.json key and the admin_tour_progress row key.
// - match: exact path under /admin, or a RegExp on the whole path; first match wins, so specific before broad.
// - version: bump to show the tour again to people who finished the old one.
// - steps: 3-6; step 1 is a centred intro, the last points at the main action. A target is data-tour="page.part" on a
//   visible element; steps whose target is absent are skipped.
// - Copy: '<id>.<n>.title' / '<id>.<n>.body' in admin.tours.json for all 9 locales (tours.test.ts checks it).
import type { AdminTour, TourStep } from './types'
import { homeTour } from './home'
import { dashboardTour } from './dashboard'
import { ordersTour } from './orders'
import { productsTour, productFormTour, categoriesTour, brandsTour, catalogEnrichmentTour, dataSourceTour, driveTour } from './catalog'
import { draftsTour, trafficTour } from './overview'
import {
  packingTour,
  quickScanTour,
  subscriptionsTour,
  returnsTour,
  replacementsTour,
  delhiveryTour,
  packingSlipsTour,
  labelsTour,
  orderDetailTour,
} from './fulfilment'
import { inventoryTour, suppliersTour, purchaseOrdersTour, shelvingTour, warehousesTour } from './inventory'
import { customersTour, customerDetailTour, crmTour, tasksTour, reviewsTour, businessCustomersTour, businessRfqsTour } from './customers'
import { supportTour, whatsappTour } from './conversations'
import { campaignsTour, customerProgramsTour, messagingTour, messagingTemplatesTour, couponsTour, offersTour, reviewFormsTour, socialPostsTour } from './marketing'
import { googleAdsTour, merchantTour, metaAdsTour, amazonAdsTour, flipkartAdsTour, myntraAdsTour, ajioAdsTour } from './advertising'
import { amazonTour, flipkartTour, myntraTour, ajioTour } from './channels'
import { financialTour, paymentConfirmationsTour, invoicesTour, quotationsTour, cashSaleTour, gstTour } from './finance'
import { agentTour, agentLogsTour } from './assistant'
import { siteBuilderTour, siteControlsTour, productControlsTour, teamHubTour, settingsHubTour } from './store-settings'
import { setupTour } from './setup'

export type { AdminTour, TourStep, TourProgress, TourStatus, TourPlacement } from './types'
export { ALL_TOURS } from './types'
export { autoStartApplies, shouldAutoStart, NEW_STORE_DAYS, NEW_ADMIN_DAYS } from './auto-start'

export const TOURS: AdminTour[] = [
  homeTour,
  dashboardTour,
  draftsTour,
  trafficTour,
  ordersTour,
  orderDetailTour,
  packingTour,
  quickScanTour,
  subscriptionsTour,
  returnsTour,
  replacementsTour,
  delhiveryTour,
  packingSlipsTour,
  labelsTour,
  productFormTour,
  productsTour,
  categoriesTour,
  brandsTour,
  catalogEnrichmentTour,
  dataSourceTour,
  driveTour,
  inventoryTour,
  suppliersTour,
  purchaseOrdersTour,
  shelvingTour,
  warehousesTour,
  customerDetailTour,
  customersTour,
  crmTour,
  tasksTour,
  reviewsTour,
  businessCustomersTour,
  businessRfqsTour,
  supportTour,
  whatsappTour,
  campaignsTour,
  customerProgramsTour,
  messagingTour,
  messagingTemplatesTour,
  couponsTour,
  offersTour,
  reviewFormsTour,
  socialPostsTour,
  googleAdsTour,
  merchantTour,
  metaAdsTour,
  amazonAdsTour,
  flipkartAdsTour,
  myntraAdsTour,
  ajioAdsTour,
  amazonTour,
  flipkartTour,
  myntraTour,
  ajioTour,
  paymentConfirmationsTour,
  financialTour,
  invoicesTour,
  quotationsTour,
  cashSaleTour,
  gstTour,
  agentLogsTour,
  agentTour,
  siteBuilderTour,
  siteControlsTour,
  settingsHubTour,
  productControlsTour,
  teamHubTour,
  setupTour,
]

/** '/dashboard' on an admin host and '/admin/dashboard' elsewhere both become '/admin/dashboard'. */
export function normalizeTourPath(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/'
  if (path === '/admin' || path.startsWith('/admin/')) return path
  return path === '/' ? '/admin' : `/admin${path}`
}

export function tourForPath(pathname: string): AdminTour | null {
  const path = normalizeTourPath(pathname)
  return TOURS.find(t => (typeof t.match === 'string' ? t.match === path : t.match.test(path))) ?? null
}

/** The steps that can be shown now: a target must be on the page, mobile:false steps drop out on phones and indiaOnly ones abroad. */
export function visibleSteps(steps: TourStep[], presentTargets: ReadonlySet<string> | readonly string[], isMobile: boolean, india = true): TourStep[] {
  const present = new Set(presentTargets)
  return steps.filter(s => !(isMobile && s.mobile === false) && (india || !s.indiaOnly) && (!s.target || present.has(s.target)))
}

export const TOUR_SCOPES = [...new Set(TOURS.flatMap(t => (t.scope ? [t.scope] : [])))]
