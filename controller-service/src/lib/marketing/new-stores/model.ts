import { addDays, type Period } from '@/lib/overview/period'

// "New stores" (Marketing): what each way of reaching businesses brought, against a goal. Counts only, no names.
// docs/NEW_STORES.md says where each number comes from. No server imports: the page reads this file.

export const NEW_STORES_API = '/api/controller/marketing/new-stores'

/** In the order the page shows them. */
export const WAYS = ['calls', 'whatsapp', 'emails', 'known', 'partners', 'ads', 'own'] as const
export type Way = (typeof WAYS)[number]

export const COUNTS = ['contacts', 'answers', 'previews', 'opened', 'signups', 'live', 'paid'] as const
export type CountKey = (typeof COUNTS)[number]

/** What nobody can count for a way; the page shows a dash, never 0. */
export const NOT_COUNTED: Partial<Record<Way, readonly CountKey[]>> = {
  whatsapp: ['previews', 'opened'],
  partners: ['contacts', 'previews', 'opened'],
  ads: ['answers', 'previews', 'opened'],
  own: ['contacts', 'answers', 'previews', 'opened'],
}
export const isCounted = (way: Way, key: CountKey) => !NOT_COUNTED[way]?.includes(key)

/** Why a cost isn't fully known. */
export const COST_GAPS = ['call_price', 'mailbox', 'google_ads', 'meta_ads', 'ads_currency'] as const
export type CostGap = (typeof COST_GAPS)[number]

/** `paise` is the part we know; with gaps the real cost is higher. */
export interface Cost {
  paise: number
  gaps: CostGap[]
}

export type WayNumbers = Record<CountKey, number> & { cost: Cost }
export type Numbers = Record<Way, WayNumbers>

export const noCost = (): Cost => ({ paise: 0, gaps: [] })
export const emptyWay = (): WayNumbers => ({ contacts: 0, answers: 0, previews: 0, opened: 0, signups: 0, live: 0, paid: 0, cost: noCost() })
export const emptyNumbers = () => Object.fromEntries(WAYS.map(w => [w, emptyWay()])) as Numbers

function add(to: WayNumbers, more: Partial<WayNumbers> | undefined): void {
  for (const k of COUNTS) to[k] += more?.[k] ?? 0
  to.cost = { paise: to.cost.paise + (more?.cost?.paise ?? 0), gaps: [...new Set([...to.cost.gaps, ...(more?.cost?.gaps ?? [])])] }
}
/** Adds `more` to `to`; a day kept before a way or a number existed just has none. */
export function addNumbers(to: Numbers, more: Partial<Record<Way, Partial<WayNumbers>>>): Numbers {
  for (const w of WAYS) add(to[w], more[w])
  return to
}
export function totalOf(n: Numbers): WayNumbers {
  const sum = emptyWay()
  for (const w of WAYS) add(sum, n[w])
  return sum
}

export const SPANS = ['today', 'week', 'all'] as const
export type Span = (typeof SPANS)[number]
export const isSpan = (v: unknown): v is Span => SPANS.includes(v as Span)

export interface Mark {
  day: string
  stores: number
}
/** Typed in by staff; nothing here has a default. */
export interface Goal {
  from: string
  until: string
  least: number
  planned: number
  best: number
  marks: Mark[]
}
export const MARKS_MAX = 12
export const STORES_MAX = 10_000

/** Without a goal the page looks back this many days. */
export const NO_GOAL_DAYS = 30

export function spanRange(span: Span, today: string, goal: Pick<Goal, 'from'> | null): Period {
  if (span === 'today') return { from: today, to: today }
  if (span === 'week') return { from: addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)), to: today }
  const from = goal?.from ?? addDays(today, 1 - NO_GOAL_DAYS)
  return { from: from < today ? from : today, to: today }
}

export interface GoalState {
  stores: number
  /** Counted once, suspended or closed since. */
  left: number
  /** A mark is due on its day. */
  due: Mark | null
  behind: number
  next: Mark | null
  daysLeft: number
}

export function goalState(goal: Goal, stores: number, left: number, today: string): GoalState {
  // The planned number is the mark of the last day.
  const marks = [...goal.marks.filter(m => m.day < goal.until), { day: goal.until, stores: goal.planned }].sort((a, b) => a.day.localeCompare(b.day))
  const due = marks.filter(m => m.day <= today).at(-1) ?? null
  const days = (Date.parse(`${goal.until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
  return { stores, left, due, behind: Math.max(0, (due?.stores ?? 0) - stores), next: marks.find(m => m.day > today) ?? null, daysLeft: Math.max(0, days) }
}

/** One evening, as it was kept. */
export interface KeptDay {
  day: string
  /** False: prices, replies or the rest of the evening may still arrive. */
  closed: boolean
  numbers: Numbers
}
export const DAYS_PAGE_SIZE = 14

export const SETTINGS_FAULTS = ['days', 'order', 'marks', 'nobody'] as const
export type SettingsFault = (typeof SETTINGS_FAULTS)[number]

export interface TeamMember {
  id: string
  name: string
}
export interface NewStoresView {
  span: Span
  range: Period
  numbers: Numbers
  goal: Goal | null
  state: GoalState | null
  /** Live stores whose products couldn't be looked at: they may belong to the count. */
  unseen: number
  /** The evening mail: off until somebody switches it on. */
  mail: { on: boolean; to: string[] }
  team: TeamMember[]
  at: string
}
export interface KeptDays {
  rows: KeptDay[]
  total: number
}
