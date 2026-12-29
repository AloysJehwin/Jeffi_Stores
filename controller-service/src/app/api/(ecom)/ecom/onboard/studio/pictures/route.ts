import { NextRequest, NextResponse } from 'next/server'
import { allowanceOf } from '@controller/lib/site-studio/allowance'
import { fail, studioOf, studioView } from '@controller/lib/site-studio/http'
import { buildRunning, claimPictures } from '@controller/lib/site-studio/sessions'
import { reload, runPictures } from '@controller/lib/site-studio/build'

export const dynamic = 'force-dynamic'
export const maxDuration = 180

// The product photos of a built site, made again (its photo step made none because the image service was down).
// Part of the AI's design, so a store's wait for its plan's payment, or for the design's own in Your site, too; the
// pages are kept as they are.
export async function POST(request: NextRequest) {
  const ctx = await studioOf(request)
  if (ctx instanceof NextResponse) return ctx
  const { session } = ctx
  if (!Object.keys(session.pages ?? {}).length) return fail('Build your site first.', 409)
  const allowance = allowanceOf(session)
  if (allowance.afterPayment) return fail('The AI makes your product photos once your plan is paid.', 403, { code: 'after_payment' })
  if (allowance.payFirst) return fail('The AI makes your product photos with your site design: pay for it in Your site.', 402, { code: 'pay_first' })
  if (buildRunning(session)) return fail('Your site is being built. Wait for it to finish first.', 409, { code: 'running' })
  if (session.progress && !(await claimPictures(session.id))) return fail('Your product photos are already being made. They will show in a minute or two.', 409, { code: 'running' })
  const r = await runPictures(session)
  if (!r.made) {
    console.error('[studio] product photos failed again:', r.error)
    return fail('Product photos could not be made right now: the image service is not available. Your pages are kept; try again later.', 503, { code: 'pictures_unavailable' })
  }
  return NextResponse.json({ ...(await studioView(await reload(session.id))), pictures: r.made })
}
