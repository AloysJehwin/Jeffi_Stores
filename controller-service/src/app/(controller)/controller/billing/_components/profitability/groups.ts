export const DESCRIPTION = 'Income from stores against what the platform spends on them, overall or for one store.'

export const GROUPS = {
  income: { title: 'Income', hint: 'what stores were billed, and the wallet cash behind it' },
  spend: { title: 'Spend', hint: 'what the platform paid out: AI providers, cloud, messaging, domains' },
  stores: { title: 'Stores', hint: 'income, direct spend and profit per store' },
}

/** The Billing tab that opens this page. */
export const PROFITABILITY_TAB = { id: 'profitability', label: 'Profitability', href: '/billing/profitability' }
