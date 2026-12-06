import { plainDuration, type DurationWords } from './shared'

// Where each built-in template sits on the Agents screen: its audience group and its use. One place; a slug that is
// not listed falls back to its trigger event, then to Sales.
export const USES = ['showcase', 'sales', 'support', 'payments', 'retention', 'onboarding', 'compliance', 'billing'] as const
export type TemplateUse = (typeof USES)[number]

export const USE_LABEL: Record<TemplateUse, string> = {
  showcase: 'Showcase', sales: 'Sales', support: 'Support', payments: 'Payments & orders', retention: 'Retention', onboarding: 'Onboarding', compliance: 'Compliance', billing: 'Billing',
}

// Shoppers are not a group any more: their agents belong to each store's admin panel, so no shopper template is offered.
export const GROUPS: readonly { audience: string; label: string; uses: readonly TemplateUse[] }[] = [
  { audience: 'lead', label: 'Business leads', uses: ['showcase', 'sales', 'support', 'payments', 'retention', 'onboarding'] },
  { audience: 'owner', label: 'Store owners', uses: ['onboarding', 'compliance', 'billing', 'support'] },
]

const USE_OF_SLUG: Record<string, TemplateUse> = {
  'showcase-offer': 'showcase', 'showcase-two-call': 'showcase', 'showcase-whatsapp-only': 'showcase',
  'lead-qualifier': 'sales', 'callback-booking': 'sales', 'abandoned-checkout': 'sales', 'shopping-assistant': 'sales',
  'customer-support': 'support',
  'cod-confirmation': 'payments', 'payment-reminder': 'payments', 'delivery-address-check': 'payments',
  'post-order-review': 'retention', 'feedback-nps': 'retention', 'win-back': 'retention', 'reorder-reminder': 'retention', 'trial-ending-nudge': 'retention',
  'store-onboarding-coach': 'onboarding',
  'owner-onboarding-coach': 'onboarding', 'owner-whatsapp-link-helper': 'onboarding', 'owner-domain-helper': 'onboarding',
  'owner-kyb-followup': 'compliance',
  'owner-trial-conversion': 'billing', 'owner-wallet-topup': 'billing',
  'owner-support-desk': 'support', 'owner-store-reactivation': 'support',
}

const USE_OF_EVENT: Record<string, TemplateUse> = {
  'order.placed': 'payments', 'payment.failed': 'payments', 'order.delivered': 'retention', 'review.missing': 'retention', 'checkout.abandoned': 'sales',
  'trial.ending': 'billing', 'wallet.low': 'billing', 'kyb.pending': 'compliance', 'kyb.rejected': 'compliance', 'setup.stalled': 'onboarding', 'whatsapp.unlinked': 'onboarding', 'store.inactive': 'support',
}

export const templateUse = (t: { slug: string; trigger?: { event: string } | null }): TemplateUse =>
  USE_OF_SLUG[t.slug] ?? (t.trigger ? USE_OF_EVENT[t.trigger.event] : undefined) ?? 'sales'

/** "2h", "30m", "1d": the delay as the front matter writes it. */
export function delayText(min: number, words: DurationWords = plainDuration): string {
  if (min >= 1440 && min % 1440 === 0) return words('d', min / 1440)
  if (min >= 60 && min % 60 === 0) return words('h', min / 60)
  return words('m', min)
}
