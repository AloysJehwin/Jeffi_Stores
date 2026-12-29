import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { listPlans, planFeatureMatrix, type DomainPlan } from '@/lib/tenant-registry'
import { platformBrandName } from '@/lib/catalog/brand'
import { planPricesFor } from '@controller/lib/region/plan-prices'
import { fromAmount } from '@controller/lib/region/plan-price-book'
import { HOME_COUNTRY } from '@controller/lib/region/signup-countries'

// A controller.ecom translator.
type T = (key: any, values?: any) => string

/** "₹2,235", paise only when the figure has them. */
export const inrPrice = (inr: number) => formatPlatformMoney(inr, { fractionDigits: Number.isInteger(inr) ? 0 : 2 })

/** A plan's month as the pricing page shows it, GST in it: "₹2,235/mo incl. GST". */
export const fromLabel = (t: T, inr: number) => t('site.planFacts.from', { price: inrPrice(inr) })

/** "Plans from ₹X/mo incl. GST · live 1–2 business days after review"; no figure when prices can't be computed. */
export function plansLine(t: T, fromInr: number | null): string {
  return fromInr ? t('site.planFacts.plansFrom', { price: inrPrice(fromInr) }) : t('site.planFacts.paidPlans')
}

const quota = (p: DomainPlan) => Number(p.max_custom_domains) || 0

/** domainFaqAnswer (tenant-registry/domain-rules) in the reader's language. */
export function domainAnswer(t: T, plans: DomainPlan[]): string {
  const buy = t('site.domain.buy', { brand: platformBrandName() })
  const owned = [...plans].sort((a, b) => a.tier - b.tier).filter(p => quota(p) > 0)
  if (!owned.length) return buy
  return `${buy} ${t('site.domain.owned', { plan: owned[0].name, list: owned.map(p => `${p.name} ${quota(p)}`).join(', ') })}`
}

/** domainAllowance in the reader's language. */
export function domainAllowanceText(t: T, max: number | string | null): string {
  const n = Number(max) || 0
  return n === 0 ? t('site.domain.allowanceBuy', { brand: platformBrandName() }) : t('site.domain.allowanceOwn', { count: String(n) })
}

/** Active store plans, their scope matrix and the lowest month of India's price book, each empty/null if the control plane is down. */
export async function loadPlanFacts() {
  const [plans, matrix, book] = await Promise.all([
    listPlans('store', { cached: true }).catch(() => [] as Awaited<ReturnType<typeof listPlans>>),
    planFeatureMatrix().catch(() => ({}) as Record<string, Set<string>>),
    planPricesFor(HOME_COUNTRY).catch(() => null),
  ])
  const froms = (book?.plans ?? []).filter(b => plans.some(p => p.slug === b.slug)).map(b => fromAmount(b, 'monthly')?.total).filter((n): n is number => n != null)
  return { plans, matrix, fromInr: froms.length ? Math.min(...froms) : null }
}
