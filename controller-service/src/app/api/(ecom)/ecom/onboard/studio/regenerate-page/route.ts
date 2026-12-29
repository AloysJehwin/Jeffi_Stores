import { NextRequest, NextResponse } from 'next/server'
import { aiUnavailable, fail, readJson, showcaseElsewhere, sseResponse, studioOf, studioView } from '@controller/lib/site-studio/http'
import { buildRunning, claimRebuild } from '@controller/lib/site-studio/sessions'
import { COST } from '@controller/lib/site-studio/allowance'
import { FREE_RETRIES, reload, runPageRebuild } from '@controller/lib/site-studio/build'
import { claimCorrection, releaseCorrection, runCorrection, type Correction } from '@controller/lib/site-studio/corrections'
import { WALLET_URL } from '@controller/lib/showcase-builder/build'
import { PaidGenerationError } from '@/lib/ai/paid-generation'
import { freeBudgetLeft } from '@controller/lib/site-studio/funded'
import { CARD_KEY, type StudioPlan } from '@/lib/site/studio'
import { showcaseGenerate } from '@controller/lib/showcase-builder/generate'
import { requestLocale } from '@controller/lib/showcase/request-locale'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Plans and designs one page again (body: { page: "store:about", price? }), streamed like generate. Counts as
// COST.regenerate corrections: free within the week's allowance, the rest charged (price: the per-correction price the
// owner saw, { amount, currency }; priceInr: the same in rupees). With { retry: true }, a page that failed in the free
// generation is tried again for free (at most FREE_RETRIES times per page, within the free budget).
export async function POST(request: NextRequest) {
  const ctx = await studioOf(request)
  if (ctx instanceof NextResponse) return ctx
  const { session } = ctx
  const body = await readJson(request)
  const key = typeof body?.page === 'string' ? body.page : ''
  // The site's product card isn't a planned page, but a store can design it again like one.
  const card = key === CARD_KEY && session.product !== 'showcase'
  if (!card && !(session.plan as StudioPlan | null)?.pages.some(p => p.key === key)) return fail('That page is not in your plan')
  const retry = body?.retry === true
  // A Showcase's one page designed again is its paid redesign; it has no free generation to retry.
  if (session.product === 'showcase') return retry ? showcaseElsewhere() : showcaseGenerate(ctx.owner, session, body)
  if (buildRunning(session)) return fail('Your site is being built. Wait for it to finish first.', 409, { code: 'running' })
  const down = await aiUnavailable()
  if (down) return down
  if (retry) {
    if (!session.progress?.failed.includes(key)) return fail('Only a page that failed can be retried for free.')
    if ((session.progress.retries?.[key] ?? 0) >= FREE_RETRIES) return fail('This page was already retried twice. Use “Design this page again” instead.', 429)
    if (freeBudgetLeft(session) <= 0) return fail('The free generation budget is used up. You can design this page again with your free changes.', 429)
  }
  let correction: Correction | null = null
  if (!retry) {
    if (!Object.keys(session.pages ?? {}).length) return fail('Build your site first.', 409)
    const claim = await claimCorrection(session, COST.regenerate, body?.price ?? body?.priceInr)
    if (!claim.ok) return fail(claim.error, claim.status, claim.extra)
    correction = claim.correction
  }
  const claimed = await claimRebuild(session.id, { allowEmpty: retry })
  if (!claimed) {
    if (correction) await releaseCorrection(correction)
    return fail('Your site is busy. Try again in a moment.', 409, { code: 'running' })
  }
  const fix = correction
  const locale = await requestLocale()
  return sseResponse(async send => {
    try {
      await runPageRebuild(claimed, key, send, { retry, ...(fix ? { run: (budgetInr, fn) => runCorrection(fix, budgetInr, 'Site studio page redesign', fn) } : {}) })
    } catch (err) {
      if (err instanceof PaidGenerationError) send('error', { ...err.body(), topUpUrl: WALLET_URL })
      else send('page-failed', { key, error: (err as Error).message })
    }
    send('done', await studioView(await reload(claimed.id), locale))
  })
}
