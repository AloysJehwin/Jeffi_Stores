import { TIME_ZONE } from '@jeffi/i18n'
import type { Alert } from './attention'

// The pure parts of Home: the greeting, the day line, the prompt cards and the alert order.

export type DayPeriod = 'morning' | 'afternoon' | 'evening'

/** Morning until noon, afternoon until 5 pm, evening after; by the clock in `timeZone` (the store's; India's when not given). */
export function dayPeriod(now: Date, timeZone: string = TIME_ZONE): DayPeriod {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now)) % 24
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

// What the day line counts, in the order it mentions them.
// Ids in one entry overlap (an order unshipped for 48 h is also pending), so the entry counts the largest.
const DAY_ITEMS: { key: string; ids: string[] }[] = [
  { key: 'toShip', ids: ['pendingOrders', 'pendingOver24h', 'unshippedOver48h'] },
  { key: 'cancels', ids: ['cancelRequests'] },
  { key: 'returns', ids: ['openReturns'] },
  { key: 'replies', ids: ['replyApprovals'] },
  { key: 'out', ids: ['outOfStock', 'sellingButOut'] },
  { key: 'low', ids: ['lowStock'] },
]

export interface DayItem {
  key: string
  count: number
  path: string
  tone: 'red' | 'amber'
}

/** Up to `max` counts for the day line, each with the page that lists them. */
export function dayItems(alerts: Alert[], max = 3): DayItem[] {
  const out: DayItem[] = []
  for (const { key, ids } of DAY_ITEMS) {
    const top = alerts.filter(a => ids.includes(a.id)).sort((a, b) => b.count - a.count)[0]
    if (top && top.count > 0) out.push({ key, count: top.count, path: top.path, tone: top.tone })
  }
  return out.slice(0, max)
}

export interface DayPart {
  text: string
  /** An /admin path; the part is a link. */
  path?: string
  /** The tone of the alert the count comes from. */
  tone?: 'red' | 'amber'
}

/** "4 orders to ship, 2 returns waiting and 3 items running low" as text and link parts, joined the way `locale` joins a list. */
export function dayLineParts(items: DayItem[], labelOf: (key: string, count: number) => string, locale: string): DayPart[] {
  let formatter: Intl.ListFormat
  try {
    formatter = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' })
  } catch {
    formatter = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })
  }
  return formatter.formatToParts(items.map((_, i) => String(i))).map(p =>
    p.type === 'element' ? { text: labelOf(items[Number(p.value)].key, items[Number(p.value)].count), path: items[Number(p.value)].path, tone: items[Number(p.value)].tone } : { text: p.value }
  )
}

export type ChipId = 'ship' | 'restock' | 'replies' | 'returns' | 'cancels' | 'week' | 'best' | 'offer'

// Prompts go to the model, so they stay English.
export const CHIP_PROMPTS: Record<ChipId, string> = {
  ship: 'List the orders waiting to be shipped and help me ship them.',
  restock: 'Show me the products that are low or out of stock, with how fast each one sells, and help me restock them.',
  replies: 'Show me the customer replies waiting for my approval and help me answer them.',
  returns: 'List the open returns and help me review them.',
  cancels: 'List the orders where the customer asked to cancel and help me handle them.',
  week: 'How did my store do this week? Compare it with last week.',
  best: 'Which products sell best? Show the top ten this month.',
  offer: 'Draft an offer for my customers and suggest who should get it.',
}

const CHIP_ALERTS: [ChipId, string[]][] = [
  ['ship', ['pendingOrders', 'pendingOver24h', 'unshippedOver48h']],
  ['restock', ['lowStock', 'outOfStock', 'sellingButOut']],
  ['returns', ['openReturns']],
  ['replies', ['replyApprovals']],
  ['cancels', ['cancelRequests']],
]

const GENERAL: ChipId[] = ['week', 'best', 'offer']
const CARD_ICONS: Record<ChipId, CardIcon> = {
  ship: 'Truck', restock: 'PackageX', replies: 'MessageSquareReply', returns: 'Undo2', cancels: 'XCircle', week: 'TrendingUp', best: 'Trophy', offer: 'TicketPercent',
}

/** Up to `max` cards: one per kind of waiting work, then general ones to fill up. */
export function chipIds(alerts: Alert[], max = 4): ChipId[] {
  const hits = CHIP_ALERTS.filter(([, ids]) => alerts.some(a => ids.includes(a.id) && a.count > 0)).map(([id]) => id)
  return [...hits, ...GENERAL].slice(0, max)
}

export type CardTone = 'red' | 'amber' | 'sky' | 'emerald'
export type CardIcon = 'Truck' | 'PackageX' | 'Undo2' | 'MessageSquareReply' | 'XCircle' | 'TrendingUp' | 'Trophy' | 'TicketPercent'

export interface PromptCard {
  id: ChipId
  /** English, sent to the model. */
  prompt: string
  /** What is waiting; null on a general card. */
  count: number | null
  /** Suffix of the caption key: the alert that sets the count for ship and restock, else the card id. */
  caption: string
  tone: CardTone
  icon: CardIcon
}

/** The prompt cards for `alerts`: counts, caption, tone and icon included. */
export function promptCards(alerts: Alert[], max = 4): PromptCard[] {
  return chipIds(alerts, max).map(id => {
    const base = { id, prompt: CHIP_PROMPTS[id], icon: CARD_ICONS[id] }
    const ids = CHIP_ALERTS.find(([c]) => c === id)?.[1]
    if (!ids) return { ...base, count: null, caption: id, tone: 'emerald' as const }
    const top = alerts.filter(a => ids.includes(a.id) && a.count > 0).sort((a, b) => b.count - a.count || Number(b.tone === 'red') - Number(a.tone === 'red'))[0]
    if (id === 'ship' || id === 'restock') return { ...base, count: top.count, caption: top.id, tone: top.tone }
    return { ...base, count: top.count, caption: id, tone: id === 'cancels' ? top.tone : ('sky' as const) }
  })
}

/** The `n` most urgent alerts (red before amber, the dashboard's order within a tone) and how many are left. */
export function topAlerts<T extends { tone: 'red' | 'amber' }>(alerts: T[], n: number): { shown: T[]; more: number } {
  const ordered = [...alerts.filter(a => a.tone === 'red'), ...alerts.filter(a => a.tone === 'amber')]
  return { shown: ordered.slice(0, n), more: Math.max(0, ordered.length - n) }
}
