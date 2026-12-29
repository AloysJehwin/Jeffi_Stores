import { vi } from 'vitest'
import { creditInrFor, type WalletRate } from '@jeffi/pricing'

// Stand-ins for flow.test.ts and paid.test.ts: the revisions table (each change a compare-and-set, as store.ts does it in SQL), the
// AI wallet's holds and charge rows, routed on the SQL text, and the wallet itself.

export interface Wallet {
  /** The ledger's rupees, `currency` theirs. */
  balance: number
  currency: string
  /** The rate a store abroad sees its wallet at. */
  shown?: WalletRate
  ledger: Map<string, number>
  holds: Map<string, Record<string, any>>
  usage: { price: number; walletRef: string }[]
}

export function fakeRevisions() {
  const rows: Record<string, any>[] = []
  const clock = { now: 0 }
  // before/after: the process dies around a move; fail: the move throws (the database went away).
  const die: { before?: (m: any) => boolean; after?: (m: any) => boolean; fail?: (m: any) => boolean } = {}
  const live = (r: any) => !!r.workerId && clock.now - r.workerAt < 600_000
  const statusOf = (s: string) => (s === 'ready' ? 'ready' : s === 'taken' ? 'published' : s === 'failed' || s === 'dropped' ? 'discarded' : 'building')
  const at = () => new Date(clock.now).toISOString()
  const view = (r: any) => structuredClone({ ...r, working: live(r) })
  const find = (id: string) => rows.find(r => r.id === id && r.kind === 'custom')
  const never = () => new Promise<never>(() => {})
  const isOpen = (r: any) => ['building', 'ready', 'failed'].includes(r.status)
  let seq = 0
  const api = {
    getCustom: async (id: string) => (find(id) ? view(find(id)) : null),
    latestCustom: async (siteId: string) => {
      const r = rows.filter(x => x.siteId === siteId && x.kind === 'custom').at(-1)
      return r ? view(r) : null
    },
    insertCustom: async (i: any) => {
      for (const r of rows) if (r.siteId === i.siteId && r.kind === 'redesign' && isOpen(r)) r.status = 'discarded'
      if (rows.some(r => r.siteId === i.siteId && isOpen(r))) return null
      const id = `c0000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
      rows.push({ id, kind: 'custom', siteId: i.siteId, ownerId: i.ownerId, tenantId: i.tenantId, stage: 'wishes', status: 'building', wishes: i.wishes, custom: {}, page: null, theme: null, business: null, content: null, studio: null, prior: null, chargeRef: null, charged: null, refundedAt: null, attempts: 0, workerId: null, workerAt: null, spentInr: 0, error: null, createdAt: at(), updatedAt: at(), readyAt: null })
      return id
    },
    saveWishes: async (id: string, wishes: unknown) => {
      const r = find(id)
      if (!r || r.stage !== 'wishes') return null
      r.wishes = wishes
      return view(r)
    },
    move: async (id: string, m: any) => {
      if (die.before?.(m)) return never()
      if (die.fail?.(m)) throw new Error('connection terminated')
      const r = find(id)
      if (!r || !m.from.includes(r.stage)) return null
      if (m.by === 'free' ? live(r) : m.by !== 'any' && r.workerId !== m.by) return null
      if (m.to) r.stage = m.to
      const status = m.status === undefined ? (m.to ? statusOf(m.to) : null) : m.status
      if (status) r.status = status
      if (m.worker !== undefined) Object.assign(r, { workerId: m.worker, workerAt: m.worker ? clock.now : null })
      if (m.attempts === 'first') r.attempts = 1
      if (m.attempts === 'next') r.attempts += 1
      if (m.attempts === 'undo') r.attempts = Math.max(0, r.attempts - 1)
      const { custom, ready, ...fields } = m.set ?? {}
      if (custom) r.custom = { ...r.custom, ...structuredClone(custom) }
      for (const [k, v] of Object.entries(fields)) if (v !== undefined) r[k] = v
      if (ready) r.readyAt ??= at()
      r.updatedAt = at()
      const out = view(r)
      return die.after?.(m) ? never() : out
    },
    heartbeat: async (id: string, worker: string) => {
      const r = find(id)
      if (!r || r.workerId !== worker) return false
      r.workerAt = clock.now
      return true
    },
    addCustomSpend: async (id: string, inr: number) => {
      const r = find(id)
      if (r && inr > 0) r.spentInr = Math.round((r.spentInr + inr) * 10_000) / 10_000
    },
    markRefunded: async (id: string) => {
      const r = find(id)
      if (!r || r.refundedAt || !(r.charged?.amount > 0)) return false
      r.refundedAt = at()
      return true
    },
    keepPrior: async () => true,
    stalledCustoms: async () => rows.filter(r => r.kind === 'custom' && ['openings', 'building', 'checking', 'changing'].includes(r.stage) && !live(r)).map(view),
    unrefundedCustoms: async () => rows.filter(r => r.kind === 'custom' && r.stage === 'failed' && r.charged?.amount > 0 && !r.refundedAt).map(view),
  }
  return { rows, clock, die, api }
}

/** @/lib/payments/wallet: a credit in the store's own currency moves the balance it sees by exactly that. */
export const fakeWallet = (w: Wallet) => ({
  getWalletBalance: vi.fn(async () => ({ balance: w.balance, minBalance: 0, currency: w.currency, unlimited: false, ...(w.shown ? { shown: w.shown } : {}) })),
  walletCanPay: vi.fn(async (_t: string, amount: number) => ({ ok: w.balance >= amount, balance: w.balance, floor: 0, unlimited: false, shortInr: Math.max(0, amount - w.balance) })),
  creditWallet: vi.fn(async (o: any) => {
    if (w.ledger.has(o.externalRef)) return { ok: true, credited: false, balance: w.balance }
    const inr = o.own ? creditInrFor(w.balance, o.own.minor, w.shown!) : o.amountInr
    w.ledger.set(o.externalRef, inr)
    w.balance += inr
    return { ok: true, credited: true, balance: w.balance }
  }),
  setWalletRate: vi.fn(async (_t: string, r: WalletRate) => {
    w.shown = { currency: r.currency, perInr: r.perInr }
    return { ok: true, moved: 0 }
  }),
})

/** ai_wallet_holds and ai_usage, for the hold helpers and the charge rows. */
export const fakeSql = (w: Wallet) => (text: string, p: any[] = []) => {
  const key = `${p[0]}|${p[1]}`
  const h = w.holds.get(key)
  const res = (rows: unknown[] = []) => ({ rows, rowCount: rows.length })
  if (text.startsWith('INSERT INTO ai_wallet_holds')) {
    w.holds.set(key, { cap_inr: String(p[2]), margin: String(p[3]), usage_db: p[5], cost_inr: '0', settled_by: null, charged_inr: null })
    return res([{}])
  }
  if (text.includes('FOR UPDATE') || text.startsWith('SELECT settled_by, charged_inr, usage_db')) return res(h ? [{ ...h }] : [])
  if (text.includes('SET settled_at')) return res([Object.assign(h!, { settled_by: p[2], charged_inr: String(p[3]), cost_inr: String(p[4]) })])
  if (text.includes('INSERT INTO ai_usage')) {
    w.usage.push(p.length === 4 ? { price: Number(p[1]), walletRef: p[2] } : { price: Number(p[0]), walletRef: p[1] })
    return res([{}])
  }
  throw new Error(`unexpected SQL: ${text}`)
}
