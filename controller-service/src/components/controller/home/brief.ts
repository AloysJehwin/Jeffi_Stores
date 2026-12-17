import type { AttentionItem } from '@/lib/overview/attention'
import type { CardTone } from '@/lib/admin/home/brief'

// The pure parts of the controller Home: the Overview's "Needs attention" items grouped into what the day line
// counts and the prompt cards offer.

export type GroupId = 'approvals' | 'payments' | 'down' | 'setups' | 'wallets'
export type GeneralId = 'week' | 'ai' | 'attention' | 'newStores'
export type CardId = GroupId | GeneralId
export type CardIcon = 'ClipboardCheck' | 'CreditCard' | 'ServerOff' | 'Wrench' | 'Wallet' | 'TrendingUp' | 'Bot' | 'ShieldAlert' | 'Store'

// Attention kinds (lib/overviews) by group, in the order the day line mentions them. `path` opens when a group has several stores.
const GROUPS: { id: GroupId; kinds: string[]; path: string }[] = [
  { id: 'approvals', kinds: ['pending_approval', 'kyc_pending', 'service_approval'], path: '/approvals' },
  { id: 'payments', kinds: ['failed_payment', 'billing_halted'], path: '/billing?tab=list' },
  { id: 'down', kinds: ['store_down'], path: '/store-status?tab=list' },
  { id: 'setups', kinds: ['provisioning_failed', 'provisioning_stuck', 'migration_failed'], path: '/instances?tab=list' },
  { id: 'wallets', kinds: ['wallet_low', 'servers_grace', 'servers_paused'], path: '/billing?tab=list' },
]

export interface HomeGroup {
  id: GroupId
  count: number
  path: string
  tone: CardTone
}

const TONE: Record<AttentionItem['severity'], CardTone> = { critical: 'red', warning: 'amber', info: 'sky' }
const RANK: Record<CardTone, number> = { red: 0, amber: 1, sky: 2, emerald: 3 }

/** What is waiting, one entry per group with items: the stores counted, the worst tone, the page that lists them. */
export function groupAttention(items: Pick<AttentionItem, 'key' | 'severity' | 'count' | 'href'>[]): HomeGroup[] {
  const out: HomeGroup[] = []
  for (const g of GROUPS) {
    const hit = items.filter(i => g.kinds.includes(i.key))
    if (!hit.length) continue
    const count = hit.reduce((n, i) => n + (i.count ?? 1), 0)
    const tone = hit.map(i => TONE[i.severity]).sort((a, b) => RANK[a] - RANK[b])[0]
    out.push({ id: g.id, count, tone, path: hit.length === 1 && hit[0].href ? hit[0].href : g.path })
  }
  return out
}

/** Urgent groups first (red, amber, sky), keeping the listed order within a tone. */
export const urgent = (groups: HomeGroup[]): HomeGroup[] => [...groups].sort((a, b) => RANK[a.tone] - RANK[b.tone])

// Prompts go to the model, so they stay English.
export const PROMPTS: Record<CardId, string> = {
  approvals: 'List the store applications, KYC submissions and service approvals waiting for review, and what each one needs.',
  payments: 'Which stores have a failed subscription payment? Show what each one owes and since when.',
  down: 'Which live stores have a stopped instance? Show what is wrong with each.',
  setups: 'List the stores with failed or stuck provisioning, or a failed schema release, and what went wrong.',
  wallets: 'Which store wallets are below the minimum or below zero? Show the balance and what is paused.',
  week: 'How did the platform do this week? Compare revenue and new stores with last week.',
  ai: 'Which stores spend the most on AI this month?',
  attention: 'Are there any stores that need attention right now?',
  newStores: 'Show the new stores from this month and how far each one got.',
}

const ICONS: Record<CardId, CardIcon> = {
  approvals: 'ClipboardCheck', payments: 'CreditCard', down: 'ServerOff', setups: 'Wrench', wallets: 'Wallet', week: 'TrendingUp', ai: 'Bot', attention: 'ShieldAlert', newStores: 'Store',
}

const GENERAL: GeneralId[] = ['week', 'ai', 'attention', 'newStores']

export interface HomeCard {
  id: CardId
  /** English, sent to the model. */
  prompt: string
  /** What is waiting; null on a general card. */
  count: number | null
  tone: CardTone
  icon: CardIcon
}

/** Up to `max` cards: one per kind of waiting work (worst first), then general questions to fill up. */
export function homeCards(groups: HomeGroup[], max = 4): HomeCard[] {
  const waiting: HomeCard[] = urgent(groups).map(g => ({ id: g.id, prompt: PROMPTS[g.id], count: g.count, tone: g.tone, icon: ICONS[g.id] }))
  const general: HomeCard[] = GENERAL.map(id => ({ id, prompt: PROMPTS[id], count: null, tone: 'emerald', icon: ICONS[id] }))
  return [...waiting, ...general].slice(0, max)
}

/** Up to `max` counts for the day line, worst first. */
export const dayGroups = (groups: HomeGroup[], max = 3): HomeGroup[] => urgent(groups).slice(0, max)
