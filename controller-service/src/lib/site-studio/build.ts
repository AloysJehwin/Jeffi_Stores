import 'server-only'
import type { PageDoc } from '@jeffi/site-blocks'
import {
  addPictures,
  CARD_KEY,
  generateCard,
  generatePage,
  isUtilityPage,
  libraryCard,
  libraryPage,
  pageWeight,
  regeneratePage,
  runPageBudget,
  runStudioWithModel,
  sampleCatalog,
  sectionCallInr,
  studioSpentInr,
  StudioAiDownError,
  StudioBudgetError,
  type CostModel,
  type DesignDirection,
  type PlannedPage,
  type SampleCatalog,
  type StudioBrief,
  type StudioCtx,
  type StudioEvent,
  type StudioModel,
  type StudioPlan,
} from '@/lib/site/studio'
import { buildOrder } from '@/lib/site/studio/order'
import type { Charged } from '@controller/lib/showcase/price-view'
import type { SseSend } from './http'
import { AI_UNAVAILABLE_CODE } from '@/lib/site/ai-status'
import { BUDGET_INR } from './allowance'
import { freeBudgetLeft, funded } from './funded'
import { PaidGenerationError } from '@/lib/ai/paid-generation'
import {
  finishBuild,
  getStudioSessionById,
  saveBuildProgress,
  saveStudioPage,
  settleRebuild,
  updateStudioSession,
  type StudioProgress,
  type StudioSession,
} from './sessions'

// The live build behind the studio's generate and regenerate-page streams. Each finished page is saved at once, so a
// closed tab or a dropped connection keeps what was built; the wizard picks the session up again from the database.
// A full build designs several pages at once (the product card beside them), each on its share of the free budget.

export function studioCtx(s: StudioSession, plan?: StudioPlan): StudioCtx {
  return { brief: s.brief as StudioBrief, plan: plan ?? (s.plan as StudioPlan), direction: s.direction as DesignDirection, sessionId: s.id }
}

// Home first, then the header and footer, the main pages and the working pages (shared with Site Builder's redesign).
export { buildOrder }

/** A photo for every sample product (the new store is seeded with them), made last from what the free budget has left. */
const PICTURES = Number(process.env.SITE_STUDIO_SAMPLE_PICTURES ?? Infinity) // a cap; 0 turns them off
/** Kept out of the pages' shares for the photos; made (AI) photos are skipped when less than this (₹) is left, stock ones are free. */
const PICTURE_RESERVE_INR = 15
/** The product card's share (₹), held while it is designed beside the pages. */
const CARD_RESERVE_INR = 30
/** Pages designed at once. */
const pageLanes = () => Math.max(1, Math.floor(Number(process.env.SITE_STUDIO_PAGE_CONCURRENCY)) || 3)
/** The model the working pages (sign in, account, policies…) are written on. */
const utilityModel = () => (process.env.SITE_STUDIO_UTILITY_MODEL || 'agent') as StudioModel
/** How often a running build saves the sections being written, for an owner following it from elsewhere. */
const LIVE_SAVE_MS = 4000
/** A sample product the photo step can still make a photo for. */
const unpictured = (p: SampleCatalog['products'][number]) => !p.images?.length && !!p.imagePrompt

// A page's finished doc travels in the database, not over the stream.
const slim = (e: StudioEvent) => (e.type === 'done' ? { type: e.type, page: e.page, skipped: e.skipped } : e)

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

/**
 * The owner's free generation (or the resume of one that never finished), streamed page by page. Its budget is what
 * the session has left of the free cap, so a resumed build cannot spend it twice. Each step (the catalogue, the card,
 * a page, the photos) runs funded on a share of it and records what it spent as it ends; a running step holds its
 * whole share. A page's share is what is left (less the photos' reserve) by its expected cost among the pages not yet
 * started (studio/cost.ts); once what is left cannot pay for one call, the pages are made from library sections.
 */
export async function runStudioBuild(session: StudioSession, send: SseSend): Promise<StudioSession | null> {
  const id = session.id
  const ctx = studioCtx(session)
  const order = buildOrder(ctx.plan)
  const done = order.filter(p => session.pages?.[p.key]).map(p => p.key)
  const failed: string[] = []
  // The pages being designed and the section each is on: an owner who left the step (or the setup page) follows them.
  const running = new Set<string>()
  const sections: NonNullable<StudioProgress['sections']> = {}
  let pictures: StudioProgress['pictures']
  const progress = (page?: string, message?: string): StudioProgress => ({
    page,
    done: [...done],
    failed: [...failed],
    total: order.length,
    message,
    at: new Date().toISOString(),
    ...(running.size ? { building: [...running], sections: { ...sections } } : {}),
    ...(pictures ? { pictures } : {}),
  })
  const stopRunning = (key: string) => {
    running.delete(key)
    delete sections[key]
  }
  // Section progress is saved every LIVE_SAVE_MS, one write at a time, and never once the pages are over.
  let liveAt = 0
  let liveSave: Promise<void> = Promise.resolve()
  let pagesOver = false
  const track = (p: PlannedPage) => (e: StudioEvent) => {
    send('progress', slim(e))
    if (e.type !== 'section' || !running.has(p.key)) return
    sections[p.key] = { index: e.index, total: e.total, label: e.label }
    if (pagesOver || Date.now() - liveAt < LIVE_SAVE_MS) return
    liveAt = Date.now()
    const now = progress(p.key, `Designing ${p.label}`)
    liveSave = liveSave.then(() => saveBuildProgress(id, now)).catch(() => {})
  }
  const endPages = async () => {
    pagesOver = true
    await liveSave
  }

  const cap = freeBudgetLeft(session)
  let spent = 0
  const held = new Map<string, number>()
  const left = () => Math.max(0, cap - spent - [...held.values()].reduce((a, b) => a + b, 0))
  // Holds the share from its first (synchronous) line, so a step starting meanwhile shares only the rest.
  const step = async <T>(key: string, share: number, fn: () => Promise<T>): Promise<T> => {
    held.set(key, share)
    let used = 0
    try {
      return await funded(id, share, () =>
        runPageBudget(share, async () => {
          try {
            return await fn()
          } finally {
            used = studioSpentInr()
          }
        })
      )
    } finally {
      held.delete(key)
      spent += used
    }
  }

  const finished = async (p: PlannedPage, doc: PageDoc) => {
    if (!doc.order.length) throw new Error('no section could be written')
    done.push(p.key)
    stopRunning(p.key)
    await saveStudioPage(id, p.key, doc, progress(p.key, `${p.label} is ready`))
    send('page-done', { key: p.key, label: p.label })
  }
  // The site budget is gone: the page is made from library sections, and fails only when that fails too.
  const outOfBudget = async (p: PlannedPage) => {
    try {
      await finished(p, await libraryPage(ctx, p, track(p)))
    } catch (err) {
      failed.push(p.key)
      console.error(`[studio] ${p.key} from the library failed:`, errText(err))
      send('page-failed', { key: p.key, label: p.label, error: 'The free generation budget ran out before this page.' })
    }
  }

  const pending = order.filter(p => !done.includes(p.key))
  const costModel = (p: PlannedPage): CostModel => (isUtilityPage(p) && utilityModel() !== 'deep' ? 'sonnet' : 'opus')
  const weight = new Map(pending.map(p => [p.key, pageWeight(p, costModel(p))]))
  let unstarted = [...weight.values()].reduce((a, b) => a + b, 0)

  const designPage = async (p: PlannedPage) => {
    send('page', { key: p.key, label: p.label, sections: p.sections.length })
    await updateStudioSession(id, { progress: progress(p.key, `Designing ${p.label}`) })
    const w = weight.get(p.key) ?? 0
    const pool = left() - PICTURE_RESERVE_INR
    const call = sectionCallInr(costModel(p))
    // At least a write and a repair, so a one-section page (the header) is not left to the library while the site has money.
    const share = Math.min(pool, Math.max(2 * call, unstarted > 0 ? (pool * w) / unstarted : 0))
    unstarted -= w
    if (pool < call) return outOfBudget(p)
    try {
      const write = () => step(p.key, share, () => generatePage(ctx, p, track(p)))
      await finished(p, await (isUtilityPage(p) ? runStudioWithModel(utilityModel(), write) : write()))
    } catch (err) {
      if (err instanceof StudioBudgetError) return outOfBudget(p)
      if (err instanceof StudioAiDownError) throw err
      failed.push(p.key)
      console.error(`[studio] ${p.key} failed:`, errText(err))
      send('page-failed', { key: p.key, label: p.label, error: 'This page could not be designed. You can rebuild it once the rest is done.' })
    }
  }
  const runPage = async (p: PlannedPage) => {
    running.add(p.key)
    try {
      await designPage(p)
    } finally {
      stopRunning(p.key)
    }
  }

  send('start', { total: order.length, done, pages: order.map(p => ({ key: p.key, label: p.label })) })
  try {
    if (!session.catalog) {
      send('status', { message: 'Choosing sample products for your preview' })
      await updateStudioSession(id, { progress: progress(undefined, 'Choosing sample products') })
      // Photos come after the pages (below); until then the Image part draws placeholders.
      const catalog = await step('catalog', left(), () => sampleCatalog(ctx.brief, { images: 0 }))
      await updateStudioSession(id, { catalog })
      send('catalog', { products: catalog.products.length, categories: catalog.categories.length })
    }
    // The first error that stops the build (Claude down); pages not started yet are left for a resume.
    const stop: { err?: unknown } = {}
    // The site's product card, which every product list on the pages draws; without one the store's card stands in.
    const designCard = async () => {
      const share = Math.min(CARD_RESERVE_INR, Math.max(0, left() - PICTURE_RESERVE_INR))
      send('status', { message: 'Designing your product card' })
      try {
        const doc =
          share > 0
            ? await step(CARD_KEY, share, () => generateCard(ctx)).catch(err => {
                if (err instanceof StudioBudgetError) return libraryCard(ctx)
                throw err
              })
            : await libraryCard(ctx)
        if (doc) await saveStudioPage(id, CARD_KEY, doc)
      } catch (err) {
        if (err instanceof StudioAiDownError) throw err
        if (!(err instanceof StudioBudgetError)) console.error('[studio] product card failed:', errText(err))
      }
    }
    const card =
      session.product !== 'showcase' && ctx.brief.kind !== 'showcase' && !session.pages?.[CARD_KEY]
        ? designCard().catch(err => {
            stop.err ??= err
          })
        : null
    // Home first (buildOrder), then the rest as lanes free up.
    let next = 0
    const lane = async () => {
      while (!stop.err && next < pending.length) {
        const p = pending[next++]
        await runPage(p).catch(err => {
          stop.err ??= err
        })
      }
    }
    await Promise.all(Array.from({ length: Math.min(pageLanes(), pending.length) }, lane))
    await card
    await endPages()
    if (stop.err) throw stop.err
    // Kept out of the store's gallery (skipGallery); stock photos are free, so a low budget only stops made ones.
    if (PICTURES > 0 && done.includes('store:home')) {
      const catalog = (await getStudioSessionById(id))?.catalog as SampleCatalog | null
      if (catalog && catalog.products.some(unpictured)) {
        send('status', { message: 'Adding product photos' })
        await updateStudioSession(id, { progress: progress(undefined, 'Adding product photos') })
        const budget = left()
        pictures = await step('pictures', budget, () => addPictures(catalog, ctx.brief, PICTURES, { ai: budget > PICTURE_RESERVE_INR })).catch(err => ({ made: 0, error: errText(err) }))
        if (pictures.made > 0) {
          await updateStudioSession(id, { catalog })
          send('catalog', { products: catalog.products.length, pictures: true })
        } else {
          console.error('[studio] product photos failed:', pictures.error)
          send('status', { message: 'Product photos could not be made right now' })
        }
      }
    }
  } catch (err) {
    console.error('[studio] build failed:', errText(err))
    await endPages()
    await updateStudioSession(id, { progress: progress(undefined, 'The build stopped') })
    if (err instanceof StudioAiDownError) {
      send('error', { error: `${err.message} The pages already built are kept.`, code: AI_UNAVAILABLE_CODE })
      return finishBuild(id, false, `${err.message} The pages already built are kept.`)
    }
    return finishBuild(id, false, 'The AI stopped before your site was finished. Try again: the pages already built are kept.')
  }
  await updateStudioSession(id, { progress: progress(undefined, failed.length ? `${done.length} of ${order.length} pages built` : 'Every page is built') })
  const homeOk = done.includes('store:home')
  return finishBuild(id, homeOk, homeOk ? undefined : 'The home page could not be designed. Try again: the pages already built are kept.')
}

/**
 * The product photos again, for a built site whose photo step stopped short (the image service was down, or the
 * budget ran out): the products still without one.
 */
export async function runPictures(session: StudioSession): Promise<{ made: number; error?: string }> {
  const catalog = session.catalog as SampleCatalog | null
  const missing = catalog?.products.filter(unpictured).length ?? 0
  const budget = Math.max(PICTURE_RESERVE_INR, freeBudgetLeft(session))
  const r = !catalog?.products.length
    ? { made: 0, error: 'There are no sample products to photograph.' }
    : !missing
      ? { made: catalog.products.filter(x => x.images?.length).length }
      : await funded(session.id, budget, () => addPictures(catalog, studioCtx(session).brief, PICTURES)).catch(err => ({ made: 0, error: errText(err) }))
  // Always written: it also releases the route's claim on the step.
  const p = session.progress
  await updateStudioSession(session.id, { ...(r.made && missing ? { catalog } : {}), ...(p ? { progress: { ...p, pictures: r, at: new Date().toISOString() } } : {}) })
  return r
}

/** A page that failed in the free generation, tried again: free, at most this many times per page. */
export const FREE_RETRIES = 2

/** One page planned and designed again (the owner's "regenerate page", or a free retry of a page that failed). */
/** Runs a rebuild's AI work and save on a budget; a paid correction (./corrections.ts) charges the wallet instead. */
export type RebuildRunner = <T>(budgetInr: number, fn: () => Promise<T>) => Promise<{ result: T } & Charged>

export async function runPageRebuild(session: StudioSession, key: string, send: SseSend, opts: { retry?: boolean; run?: RebuildRunner } = {}): Promise<StudioSession | null> {
  const ctx = studioCtx(session)
  const run: RebuildRunner = opts.run ?? (async (budgetInr, fn) => ({ result: await funded(session.id, budgetInr, fn), chargedInr: 0 }))
  if (key === CARD_KEY) return rebuildCard(session, ctx, send, run)
  const current = ctx.plan.pages.find(p => p.key === key)
  if (!current) {
    await settleRebuild(session.id)
    throw new Error('That page is not in your plan')
  }
  send('page', { key, label: current.label, sections: current.sections.length })
  // A retry counts against the free budget's remainder; a rebuild against its own page budget.
  const budget = opts.retry ? Math.min(BUDGET_INR.page, freeBudgetLeft(session)) : BUDGET_INR.page
  const tried = (ok: boolean) => {
    const p = session.progress
    if (!opts.retry || !p) return undefined
    const retries = { ...(p.retries ?? {}), [key]: (p.retries?.[key] ?? 0) + 1 }
    return ok
      ? { ...p, retries, failed: p.failed.filter(k => k !== key), done: [...new Set([...p.done, key])] }
      : { ...p, retries }
  }
  try {
    // Saved inside the run, so a page that can't be saved isn't charged.
    const { result: _r, ...charged } = await run(budget, async () => {
      const { page, doc } = await regeneratePage(ctx, current, e => send('progress', slim(e)))
      if (!doc.order.length) throw new Error('no section could be written')
      await updateStudioSession(session.id, { plan: { ...ctx.plan, pages: ctx.plan.pages.map(p => (p.key === key ? page : p)) }, ...(tried(true) ? { progress: tried(true) } : {}) })
      await saveStudioPage(session.id, key, doc)
    })
    send('page-done', { key, label: current.label, ...charged })
    return settleRebuild(session.id, undefined, { completes: opts.retry })
  } catch (err) {
    console.error(`[studio] ${opts.retry ? 'retry' : 'rebuild'} ${key} failed:`, errText(err))
    const p = tried(false)
    if (p) await updateStudioSession(session.id, { progress: p })
    await settleRebuild(session.id)
    if (err instanceof StudioAiDownError || err instanceof PaidGenerationError) throw err
    throw new Error(opts.retry ? 'This page could not be designed this time. Your other pages are kept.' : 'This page could not be designed again right now. Your current version is kept.')
  }
}

/** The product card designed again, on a page's budget; the current one is kept when it fails. */
async function rebuildCard(session: StudioSession, ctx: StudioCtx, send: SseSend, run: RebuildRunner): Promise<StudioSession | null> {
  const label = 'Product card'
  send('page', { key: CARD_KEY, label, sections: 1 })
  try {
    const { result: _r, ...charged } = await run(BUDGET_INR.page, async () => saveStudioPage(session.id, CARD_KEY, await generateCard(ctx, { library: false })))
    send('page-done', { key: CARD_KEY, label, ...charged })
    return settleRebuild(session.id)
  } catch (err) {
    console.error('[studio] rebuild product card failed:', errText(err))
    await settleRebuild(session.id)
    if (err instanceof StudioAiDownError || err instanceof PaidGenerationError) throw err
    throw new Error('The product card could not be designed again right now. Your current card is kept.')
  }
}

export const reload = (id: string) => getStudioSessionById(id)
