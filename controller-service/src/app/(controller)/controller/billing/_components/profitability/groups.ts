import type { SpendGroup } from '@controller/lib/overviews/profitability'
import type { Translate } from '@controller/components/controller/infrastructure/format'

export const DESCRIPTION = 'Income from stores against what the platform spends on them, overall or for one store.'

export const GROUPS = {
  income: { title: 'Income', hint: 'what stores were billed, and the wallet cash behind it' },
  spend: { title: 'Spend', hint: 'what the platform paid out: AI providers, cloud, messaging, domains' },
  stores: { title: 'Stores', hint: 'income, direct spend and profit per store' },
}

/** A group's label in the reader's language (GROUPS is its English). */
// i18n-keys: controller.console.profitability.groups.*
export const groupLabel = (t: Translate, k: keyof typeof GROUPS) => ({ title: t(`profitability.groups.${k}.title`), hint: t(`profitability.groups.${k}.hint`) })

// i18n-keys: controller.console.profitability.spendGroups.*
export const spendGroupText = (t: Translate, g: SpendGroup) => t(`profitability.spendGroups.${g}`)

/** The Billing tab that opens this page. */
export const PROFITABILITY_TAB = { id: 'profitability', label: 'Profitability', href: '/billing/profitability' }
