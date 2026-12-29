import 'server-only'
import { randomUUID } from 'node:crypto'
import { PaidGenerationError } from '@/lib/ai/paid-generation'
import { getShowcaseById, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { afterResponse } from '@/lib/shared/after-response'
import { siteAiKnownDown } from '@/lib/site/ai-status'
import { customEngine } from './engine'
import { holdState, NotCharged, payForOpenings, refundOnce, runOnBudget, settleDeadTry } from './money'
import { getCustom, heartbeat, move, stalledCustoms, unrefundedCustoms } from './store'
import { customPrice, takenAs } from './price'
import { CHANGES_RESERVE_INR, LOOK_RESERVE_INR, MAX_TRIES } from './switch'
import { applyDesign, keepShowing } from './apply'
import type { CustomDesign, CustomStage } from './types'

// The stages that run in the background: openings (paid), building, checking and changing. Each holds the design's
// lease (worker_id), says it is alive every minute and writes only while it holds it. A worker that died is resumed by
// the next look at the design or by the controller's sweep (resumeStage): its lease is taken over and the stage goes on,
// a try counted. Openings whose run died are settled by what was saved: both openings there, the price is taken; else it
// is given back. Once the price is taken a try never goes back to the wishes. While Claude is down a paid stage waits:
// the try is not counted, and it goes on at the first look after the outage. The switch does not stop any of this.

const errText = (err: unknown) => ((err as Error)?.message || String(err) || 'unknown error').slice(0, 300)
const aiDown = (err: unknown) => (err as Error)?.name === 'StudioAiDownError'
/** Wishes no change of the page meets (store-core custom-changes.ts): asking again in the same words would not help. */
const noChange = (err: unknown) => (err as Error)?.name === 'NoChangeError'
/** The design's AI budget is used up: trying again would only stop at it again. */
const budgetOut = (err: unknown) => (err as Error)?.name === 'StudioBudgetError'
const BEAT_MS = 60_000

class LostLease extends Error {}

function keepAlive(id: string, worker: string): () => void {
  const t = setInterval(() => void heartbeat(id, worker).catch(() => {}), BEAT_MS)
  t.unref?.()
  return () => clearInterval(t)
}

/** The design if this worker still holds it in `stage`, with its site. */
async function held(id: string, worker: string, stage: CustomStage): Promise<{ d: CustomDesign; site: ShowcaseSiteRow } | null> {
  const d = await getCustom(id)
  if (!d || d.stage !== stage || d.workerId !== worker) return null
  const site = await getShowcaseById(d.siteId)
  return site ? { d, site } : null
}

/** Can't be made: failed, and the price paid back if it was paid. */
async function failDesign(d: CustomDesign, worker: string, code: string): Promise<void> {
  const failed = await move(d.id, { from: [d.stage], to: 'failed', by: worker, worker: null, set: { error: code } })
  if (failed) await refundOnce(failed)
}

/** A try of the openings that did not pay: back to the wishes, or failed after the last try. Nothing is charged. */
async function openingsFailed(d: CustomDesign, worker: string, code: string, uncount = false): Promise<void> {
  const last = !uncount && d.attempts >= MAX_TRIES
  await move(d.id, {
    from: ['openings'],
    to: last ? 'failed' : 'wishes',
    by: worker,
    worker: null,
    ...(uncount ? { attempts: 'undo' as const } : {}),
    set: { error: last ? 'cannot_make' : code, custom: { openings: [] } },
  })
}

export async function runOpenings(id: string, worker: string): Promise<void> {
  const h = await held(id, worker, 'openings')
  if (!h) return
  const { d, site } = h
  const price = d.custom.price ?? (d.tenantId ? await customPrice(d.tenantId).catch(() => null) : null)
  if (!price) {
    await openingsFailed(d, worker, 'openings_failed', true)
    return
  }
  const stop = keepAlive(id, worker)
  let paid = false
  try {
    const { charged } = await payForOpenings(d, price, async () => {
      const made = await customEngine.openings(d, site)
      if (made.openings.length < 2) throw new Error('two openings were not made')
      // Saved before the price is taken: a run that dies after this is charged when resumed, one that dies before is not.
      const saved = await move(id, { from: ['openings'], by: worker, set: { custom: { openings: made.openings.slice(0, 2), plan: made.plan, brief: made.brief, answers: made.answers } } })
      if (!saved) throw new LostLease()
      return made
    })
    paid = true
    const done = charged.amount >= price.amount && (await move(id, { from: ['openings'], to: 'choose', by: worker, worker: null, set: { charged, error: null } }))
    if (!done) {
      // Short (the sweep gave the hold back meanwhile): settled by what the hold says.
      const now = await getCustom(id)
      if (now?.stage === 'openings' && now.workerId === worker) await settleOpenings(now, worker)
    }
  } catch (err) {
    if (err instanceof LostLease) return
    if (paid) {
      // Taken but not moved on: let go, so whoever resumes it settles it from the hold.
      console.warn(`[showcase-custom] openings of ${id} paid, not moved on: ${errText(err)}`)
      await move(id, { from: ['openings'], by: worker, worker: null }).catch(() => null)
      return
    }
    if (err instanceof PaidGenerationError) {
      const low = err.code === 'wallet_low'
      await openingsFailed(d, worker, low ? 'wallet_low' : 'openings_failed', low)
      return
    }
    if (err instanceof NotCharged) {
      console.warn(`[showcase-custom] openings of ${id} not started: ${errText(err)}`)
      await openingsFailed(d, worker, 'openings_failed', true)
      return
    }
    console.warn(`[showcase-custom] openings of ${id} failed: ${errText(err)}`)
    await openingsFailed(d, worker, aiDown(err) ? 'ai_down' : 'openings_failed', aiDown(err))
  } finally {
    stop()
  }
}

export async function runBuilding(id: string, worker: string): Promise<void> {
  const h = await held(id, worker, 'building')
  if (!h) return
  const { d, site } = h
  const stop = keepAlive(id, worker)
  try {
    const made = await runOnBudget(d, () => customEngine.rest(d, site), LOOK_RESERVE_INR + CHANGES_RESERVE_INR)
    const saved = await move(id, {
      from: ['building'],
      to: 'checking',
      by: worker,
      attempts: 'first',
      set: { page: made.page, theme: made.theme, business: made.business, content: made.content, studio: made.studio, error: null },
    })
    if (saved) await runChecking(id, worker)
  } catch (err) {
    console.warn(`[showcase-custom] building ${id} failed (try ${d.attempts}): ${errText(err)}`)
    if (aiDown(err)) await move(id, { from: ['building'], by: worker, worker: null, attempts: 'undo', set: { error: 'ai_down' } })
    else if (d.attempts >= MAX_TRIES) await failDesign(d, worker, 'cannot_make')
    // Released: the next look at the design tries again.
    else await move(id, { from: ['building'], by: worker, worker: null, set: { error: 'retrying' } })
  } finally {
    stop()
  }
}

/** The look check never fails a design: whatever happens, it ends ready. */
export async function runChecking(id: string, worker: string): Promise<void> {
  const h = await held(id, worker, 'checking')
  if (!h) return
  const { d, site } = h
  const stop = keepAlive(id, worker)
  try {
    const r = await runOnBudget(d, () => customEngine.look(d, site), CHANGES_RESERVE_INR)
    await move(id, { from: ['checking'], to: 'ready', by: worker, worker: null, set: { ...(r.page ? { page: r.page } : {}), custom: { look: r.look }, error: null, ready: true } })
  } catch (err) {
    console.warn(`[showcase-custom] look check of ${id} failed: ${errText(err)}`)
    await move(id, { from: ['checking'], to: 'ready', by: worker, worker: null, set: { error: null, ready: true } })
  } finally {
    stop()
  }
}

export async function runChanges(id: string, worker: string): Promise<void> {
  const h = await held(id, worker, 'changing')
  if (!h) return
  let { d } = h
  const { site } = h
  const changes = d.custom.changes
  if (!changes) return
  const back = changes.from
  const stop = keepAlive(id, worker)
  try {
    // Taken and showing: the round starts from the page as the owner left it.
    if (back === 'taken' && (d.custom.live ?? 'new') === 'new') {
      await keepShowing(d, site)
      d = (await getCustom(id)) ?? d
    }
    const r = await runOnBudget(d, () => customEngine.changes(d, site, changes.wishes))
    const made = { page: r.page, ...(r.theme ? { theme: r.theme } : {}), ...(r.content ? { content: r.content } : {}), ...(r.studio ? { studio: r.studio } : {}) }
    const saved = await move(id, { from: ['changing'], to: back, by: worker, worker: null, set: { ...made, custom: { changes: { ...changes, done: true } }, error: null } })
    // Taken and showing the new design: the site follows.
    if (saved && back === 'taken' && (saved.custom.live ?? 'new') === 'new' && saved.ownerId) {
      const fresh = (await getShowcaseById(site.id)) ?? site
      const applied = await applyDesign(saved.ownerId, fresh, saved, 'new')
      if (!applied.ok) console.warn(`[showcase-custom] changed ${id} not put on the site: ${applied.code}`)
    }
  } catch (err) {
    console.warn(`[showcase-custom] changes of ${id} failed (try ${d.attempts}): ${errText(err)}`)
    // The included round stays unused: the owner may ask again.
    if (aiDown(err)) await move(id, { from: ['changing'], by: worker, worker: null, attempts: 'undo', set: { error: 'ai_down' } })
    else if (noChange(err)) await move(id, { from: ['changing'], to: back, by: worker, worker: null, set: { error: 'changes_unclear', custom: { changes: { ...changes, done: false } } } })
    else if (budgetOut(err) || d.attempts >= MAX_TRIES) await move(id, { from: ['changing'], to: back, by: worker, worker: null, set: { error: 'changes_failed', custom: { changes: { ...changes, done: false } } } })
    else await move(id, { from: ['changing'], by: worker, worker: null, set: { error: 'retrying' } })
  } finally {
    stop()
  }
}

/** Openings whose run died: taken when both were saved, on to the choice; else given back, to the wishes. */
async function settleOpenings(d: CustomDesign, worker: string): Promise<void> {
  const made = (d.custom.openings?.length ?? 0) >= 2
  const h = d.tenantId && d.chargeRef ? await holdState(d.tenantId, d.chargeRef) : ({ state: 'none' } as const)
  const amount = h.state === 'open' ? await settleDeadTry(d.tenantId!, d.chargeRef!, made) : h.state === 'settled' ? h.amount : 0
  const charged = takenAs(d.custom.price, amount)
  if (made && d.custom.price && charged.amount >= d.custom.price.amount) {
    await move(d.id, { from: ['openings'], to: 'choose', by: worker, worker: null, set: { charged, error: null } })
    return
  }
  // Taken without both openings (never by this code): failed with the charge on it and paid back, later if not now.
  if (charged.amount > 0) {
    const failed = await move(d.id, { from: ['openings'], to: 'failed', by: worker, worker: null, set: { charged, error: 'cannot_make' } })
    if (failed) await refundOnce(failed)
    return
  }
  // No hold: the try died before it began, so it is not counted.
  await openingsFailed(d, worker, 'openings_failed', h.state === 'none')
}

const RUN: Partial<Record<CustomStage, (id: string, worker: string) => Promise<void>>> = {
  building: runBuilding,
  checking: runChecking,
  changing: runChanges,
}

/** Goes on with a stage whose worker died (or let go to try again); never throws. False when another worker has it. */
export async function resumeStage(d: CustomDesign): Promise<boolean> {
  if (d.working || !['openings', 'building', 'checking', 'changing'].includes(d.stage)) return false
  if (d.error === 'ai_down' && d.stage !== 'openings' && siteAiKnownDown()) return false
  const worker = randomUUID()
  const taken = await move(d.id, { from: [d.stage], by: 'free', worker, ...(d.stage === 'openings' ? {} : { attempts: 'next' as const }) }).catch(() => null)
  if (!taken) return false
  await afterResponse(async () => {
    if (taken.stage === 'openings') return settleOpenings(taken, worker)
    if (taken.attempts > MAX_TRIES) {
      if (taken.stage === 'building') return failDesign(taken, worker, 'cannot_make')
      if (taken.stage === 'checking') return void (await move(taken.id, { from: ['checking'], to: 'ready', by: worker, worker: null, set: { error: null, ready: true } }))
      const changes = taken.custom.changes
      if (changes) return void (await move(taken.id, { from: ['changing'], to: changes.from, by: worker, worker: null, set: { error: 'changes_failed' } }))
    }
    await RUN[taken.stage]?.(taken.id, worker)
  })
  return true
}

/** The controller's sweep (ai_hold_sweep, every 15 min): paid stages no worker holds go on, failed designs are paid back. */
export async function sweepCustoms(): Promise<{ resumed: number; refunded: number; waiting: number }> {
  const out = { resumed: 0, refunded: 0, waiting: 0 }
  for (const d of await stalledCustoms()) if (await resumeStage(d)) out.resumed++
  for (const d of await unrefundedCustoms()) {
    const r = await refundOnce(d).catch(() => 'failed' as const)
    if (r === 'failed') out.waiting++
    else if (r !== 'nothing') out.refunded++
  }
  return out
}

/** Starts a stage's worker after the answer. */
export function startWorker(stage: 'openings' | 'building' | 'changing', id: string, worker: string): Promise<void> {
  const run = stage === 'openings' ? runOpenings : stage === 'building' ? runBuilding : runChanges
  return afterResponse(() => run(id, worker))
}
