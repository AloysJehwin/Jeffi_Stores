// How a shop that never asked may be contacted for the first time, per country. Read at the official source on the day
// given; infra/docs/SHOP_CONTACT_RULES.md has the reading and what each message must carry. A country that is not here is
// closed. WhatsApp is never a first contact, and the AI caller calls in India only.

/** mail_check: a mail, once a person has seen the address on the shop's own page. */
export const SHOP_WAYS = ['call', 'mail', 'mail_check'] as const
export type ShopWay = (typeof SHOP_WAYS)[number]

export interface ContactRule {
  /** open: shops may be listed. hold: read, but a decision or a check is missing. closed: only with consent first. */
  state: 'open' | 'hold' | 'closed'
  /** Best first. */
  ways: readonly ShopWay[]
  /** Days the law leaves to act on a "no". Ours counts at once. */
  optOutDays: number | null
  source: string
  read: string
}

export const CONTACT_RULES: Readonly<Record<string, ContactRule>> = {
  IN: { state: 'open', ways: ['call'], optOutDays: null, source: 'https://www.trai.gov.in/sites/default/files/2026-11/CR_10112026.pdf', read: '2026-12-28' },
  US: { state: 'open', ways: ['mail'], optOutDays: 10, source: 'https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business', read: '2026-12-28' },
  AU: { state: 'open', ways: ['mail_check'], optOutDays: 5, source: 'https://www.legislation.gov.au/C2004A01214/latest/text', read: '2026-12-28' },
  IE: { state: 'hold', ways: ['mail'], optOutDays: null, source: 'https://www.irishstatutebook.ie/eli/2011/si/336/made/en/print', read: '2026-12-28' },
  GB: { state: 'hold', ways: [], optOutDays: null, source: 'https://www.gov.uk/marketing-advertising-law/direct-marketing', read: '2026-12-28' },
  DE: { state: 'closed', ways: [], optOutDays: null, source: 'https://www.gesetze-im-internet.de/uwg_2004/__7.html', read: '2026-12-28' },
}

export const OPEN_COUNTRIES = Object.keys(CONTACT_RULES).filter(c => CONTACT_RULES[c].state === 'open')

/** The way for a shop with this phone and mail, or null: then it is not kept at all. */
export function wayFor(country: string, has: { phone: string | null; email: string | null }): ShopWay | null {
  const rule = CONTACT_RULES[country]
  if (rule?.state !== 'open') return null
  return rule.ways.find(w => (w === 'call' ? has.phone : has.email)) ?? null
}
