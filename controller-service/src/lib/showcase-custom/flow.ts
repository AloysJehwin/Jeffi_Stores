import 'server-only'
import { randomUUID } from 'node:crypto'
import { priceChanged } from '@jeffi/pricing'
import type { Owner } from '@/lib/tenant-registry'
import { walletCanPay } from '@/lib/payments/wallet'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { ensureShowcaseWorkspace } from '@/lib/showcase/workspace'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import { moneyToAdd, walletMoney } from '@controller/lib/showcase/price-view'
import { walletCharge } from '@controller/lib/showcase/wallet-price'
import { WALLET_URL } from '@controller/lib/showcase-builder/build'
import { studioAiAvailable } from '@controller/lib/site-studio/http'
import { applyDesign } from './apply'
import { budgetLeft, holdRef, refundOnce, settleDeadTry } from './money'
import { customPrice, takenAs } from './price'
import { getCustom, insertCustom, latestCustom, move, saveWishes } from './store'
import { customDesignOn, MAX_CHANGE_WISHES, MAX_TRIES, OPENINGS_MIN_INR } from './switch'
import { cleanWishes, wishesFromCall, wishesReady } from './wishes'
import { resumeStage, startWorker } from './worker'
import { paidFor, type CustomDesign, type CustomStage, type Price } from './types'

// What the owner does with a custom design, each a compare-and-set on its row (store.ts), so two clicks at once do it
// once: start (asking for wishes, those said on a call filled in), save wishes, confirm (pay; the two openings are
// made), choose one (the rest is made and checked), the included round of changes, use the new design, go back to the
// old one, set it aside. The stages that take time run after the answer (worker.ts); a look at the design resumes one
// whose worker died. The switch stops new sales only (start, wishes, confirm): with it off a design paid for goes on and
// answers its owner, and nothing else answers.

export type FlowResult =
  | { ok: true; design: CustomDesign | null }
  | { ok: false; status: number; code: string; extra?: Record<string, unknown> }

const refuse = (status: number, code: string, extra?: Record<string, unknown>): FlowResult => ({ ok: false, status, code, ...(extra ? { extra } : {}) })
const OFF = refuse(404, 'off')
const ENDED: CustomStage[] = ['taken', 'failed', 'dropped']
const isOpen = (d: CustomDesign | null): d is CustomDesign => !!d && !ENDED.includes(d.stage)

/** The site's design as it stands, a stage whose worker died going on, a failed one's payment given back. */
export async function customState(site: ShowcaseSiteRow): Promise<FlowResult> {
  let d = await latestCustom(site.id)
  if (d && !d.working && ['openings', 'building', 'checking', 'changing'].includes(d.stage)) {
    if (await resumeStage(d)) d = (await getCustom(d.id)) ?? d
  }
  if (d?.stage === 'failed' && (d.charged?.amount ?? 0) > 0 && !d.refundedAt && (await refundOnce(d)) !== 'failed') d = (await getCustom(d.id)) ?? d
  if (!customDesignOn() && !paidFor(d)) return OFF
  return { ok: true, design: d }
}

/** A design asking for wishes, or the site's open one. */
export async function startCustom(owner: Owner, site: ShowcaseSiteRow): Promise<FlowResult> {
  if (!customDesignOn()) return OFF
  const open = await latestCustom(site.id)
  if (isOpen(open)) return { ok: true, design: open }
  const tenantId = await showcaseWalletTenant(site).catch(() => null)
  const id = await insertCustom({ siteId: site.id, ownerId: owner.id, tenantId, wishes: wishesFromCall(site.content) })
  const d = id ? await getCustom(id) : await latestCustom(site.id)
  return isOpen(d) ? { ok: true, design: d } : refuse(409, 'busy')
}

async function current(site: ShowcaseSiteRow, stages: CustomStage[]): Promise<CustomDesign | FlowResult> {
  const d = await latestCustom(site.id)
  if (!customDesignOn() && !paidFor(d)) return OFF
  if (!d) return refuse(404, 'none')
  return stages.includes(d.stage) ? d : refuse(409, d.working || ['openings', 'building', 'checking', 'changing'].includes(d.stage) ? 'busy' : 'stage', { stage: d.stage })
}
const isDesign = (x: CustomDesign | FlowResult): x is CustomDesign => 'stage' in x

export async function saveCustomWishes(site: ShowcaseSiteRow, raw: unknown): Promise<FlowResult> {
  const d = await current(site, ['wishes'])
  if (!isDesign(d)) return d
  const saved = await saveWishes(d.id, cleanWishes(raw))
  return saved ? { ok: true, design: saved } : refuse(409, 'stage')
}

/**
 * What a design costs the site's workspace: the price it was confirmed at once past its wishes, else the price now, and
 * none while the wallet can't be charged in the price's currency (confirming would refuse it too).
 */
export async function priceFor(site: ShowcaseSiteRow, d: Pick<CustomDesign, 'stage' | 'tenantId' | 'custom'> | null): Promise<Price | null> {
  if (d?.custom.price && d.stage !== 'wishes') return d.custom.price
  const tenantId = d?.tenantId ?? (await showcaseWalletTenant(site).catch(() => null))
  const price = await customPrice(tenantId)
  if (!price || !tenantId) return price
  const charge = await walletCharge(tenantId, price)
  return charge.ok || charge.code !== 'no_price' ? price : null
}

// A try starts only once the one before is settled: one left open (its run could not settle it) is given back; one that
// was taken goes on to the choice with its openings, else is paid back. A refusal, else null.
async function settleTryBefore(d: CustomDesign): Promise<FlowResult | null> {
  if (!d.chargeRef || !d.tenantId) return null
  const taken = await settleDeadTry(d.tenantId, d.chargeRef, false)
  if (!(taken > 0)) return null
  const charged = takenAs(d.custom.price, taken)
  if ((d.custom.openings?.length ?? 0) >= 2) {
    const on = await move(d.id, { from: ['wishes'], to: 'choose', by: 'free', set: { charged, error: null } })
    return on ? { ok: true, design: on } : refuse(409, 'busy')
  }
  return (await refundOnce({ id: d.id, tenantId: d.tenantId, charged, chargeRef: d.chargeRef })) === 'failed' ? refuse(503, 'wallet_unavailable') : null
}

/** The owner confirms what we will make at the price they saw, in its currency: the price is held and the two openings are made. */
export async function confirmCustom(site: ShowcaseSiteRow, seen: unknown): Promise<FlowResult> {
  const d = await current(site, ['wishes'])
  if (!isDesign(d)) return d
  const known = d.tenantId ?? (await showcaseWalletTenant(site).catch(() => null))
  const price = await customPrice(known).catch(() => undefined)
  if (price === undefined) return refuse(503, 'wallet_unavailable')
  if (!price) return refuse(409, 'no_price')
  if (priceChanged(seen, price)) return refuse(409, 'price_changed', { price })
  if (!wishesReady(d.wishes)) return refuse(400, 'wishes')
  const before = await settleTryBefore(d)
  if (before) return before
  if (d.attempts >= MAX_TRIES || budgetLeft(d.spentInr) < OPENINGS_MIN_INR) {
    const failed = await move(d.id, { from: ['wishes'], to: 'failed', by: 'free', set: { error: 'cannot_make' } })
    return failed ? refuse(409, 'cannot_make') : refuse(409, 'stage')
  }
  if (!(await studioAiAvailable())) return refuse(503, 'ai_down')
  const tenantId = known ?? (await ensureShowcaseWorkspace(site).catch(() => null))
  if (!tenantId) return refuse(402, 'wallet_low', { price, topUpUrl: null })
  // Taken in rupees or at the rate the wallet is shown at in the price's currency; a wallet with neither is refused.
  const charge = await walletCharge(tenantId, price)
  if (!charge.ok) return refuse(charge.code === 'no_price' ? 409 : 503, charge.code)
  const wallet = await walletCanPay(tenantId, charge.inr).catch(() => null)
  if (!wallet) return refuse(503, 'wallet_unavailable')
  if (!wallet.ok) return refuse(402, 'wallet_low', { balance: walletMoney(wallet.balance, charge.rate), needed: moneyToAdd(wallet.shortInr, charge.rate), price, topUpUrl: WALLET_URL })
  const worker = randomUUID()
  const tries = (d.custom.tries ?? 0) + 1
  const next = await move(d.id, {
    from: ['wishes'],
    to: 'openings',
    by: 'free',
    worker,
    attempts: 'next',
    set: { tenantId, chargeRef: holdRef(d.id, tries), error: null, custom: { openings: [], tries, price } },
  })
  if (!next) return refuse(409, 'busy')
  await startWorker('openings', next.id, worker)
  return { ok: true, design: next }
}

export async function chooseOpening(site: ShowcaseSiteRow, index: unknown): Promise<FlowResult> {
  const d = await current(site, ['choose'])
  if (!isDesign(d)) return d
  const i = Number(index)
  if (!Number.isInteger(i) || i < 0 || i >= (d.custom.openings?.length ?? 0)) return refuse(400, 'opening')
  const worker = randomUUID()
  const next = await move(d.id, { from: ['choose'], to: 'building', by: 'free', worker, attempts: 'first', set: { custom: { chosen: i }, error: null } })
  if (!next) return refuse(409, 'busy')
  await startWorker('building', next.id, worker)
  return { ok: true, design: next }
}

/** Up to three wishes, one line each. */
export function cleanChangeWishes(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : []
  return list
    .map(w => (typeof w === 'string' ? w.replace(/\s+/g, ' ').trim().slice(0, 300) : ''))
    .filter(w => w.length >= 3)
    .slice(0, MAX_CHANGE_WISHES)
}

/** The one included round of changes, before or after the design was taken; never charged. */
export async function askChanges(site: ShowcaseSiteRow, raw: unknown): Promise<FlowResult> {
  const d = await current(site, ['ready', 'taken'])
  if (!isDesign(d)) return d
  if (d.custom.changes?.done) return refuse(409, 'changes_used')
  const wishes = cleanChangeWishes(raw)
  if (!wishes.length) return refuse(400, 'changes')
  const from = d.stage as 'ready' | 'taken'
  const worker = randomUUID()
  const next = await move(d.id, {
    from: [from],
    to: 'changing',
    by: 'free',
    worker,
    attempts: 'first',
    status: from === 'taken' ? null : undefined,
    set: { custom: { changes: { wishes, from, at: new Date().toISOString(), done: false } }, error: null },
  })
  if (!next) return refuse(409, 'busy')
  await startWorker('changing', next.id, worker)
  return { ok: true, design: next }
}

/** The new design onto the site; the one it replaces is kept to go back to. */
export async function takeNewDesign(owner: Owner, site: ShowcaseSiteRow): Promise<FlowResult> {
  const d = await current(site, ['ready', 'taken'])
  if (!isDesign(d)) return d
  if (d.stage === 'taken' && (d.custom.live ?? 'new') === 'new') return { ok: true, design: d }
  const applied = await applyDesign(owner.id, site, d, 'new')
  if (!applied.ok) return refuse(applied.status, applied.code)
  const next = await move(d.id, { from: [d.stage], to: 'taken', by: 'free', set: { custom: { live: 'new' } } })
  return { ok: true, design: next ?? (await getCustom(d.id)) }
}

/** The design the new one replaced back onto the site; the new one stays to use again. */
export async function goBackToOld(owner: Owner, site: ShowcaseSiteRow): Promise<FlowResult> {
  const d = await current(site, ['taken'])
  if (!isDesign(d)) return d
  if (d.custom.live === 'old') return { ok: true, design: d }
  const applied = await applyDesign(owner.id, site, d, 'old')
  if (!applied.ok) return refuse(applied.status, applied.code)
  const next = await move(d.id, { from: ['taken'], by: 'free', set: { custom: { live: 'old' } } })
  return { ok: true, design: next ?? (await getCustom(d.id)) }
}

/** Set aside: before it is paid nothing was charged; after, the old design stays and the price is not paid back. */
export async function dropCustom(site: ShowcaseSiteRow): Promise<FlowResult> {
  const d = await current(site, ['wishes', 'choose', 'ready'])
  if (!isDesign(d)) return d
  const next = await move(d.id, { from: ['wishes', 'choose', 'ready'], to: 'dropped', by: 'free' })
  return next ? { ok: true, design: next } : refuse(409, 'busy')
}
