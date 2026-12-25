import { NextRequest, NextResponse } from 'next/server'
import { studioAiAvailable, studioOwner, studioProductOf, studioSiteOf, studioView } from '@controller/lib/site-studio/http'
import { showcaseStudioState } from '@controller/lib/showcase-builder/studio'
import { getStudioSession, promiseFreeDesign } from '@controller/lib/site-studio/sessions'
import { allowanceOf } from '@controller/lib/site-studio/allowance'
import { designQuote, reconcileDesignOrders } from '@controller/lib/site-studio/design-payment'
import { studioStoreContext, syncStudioStore } from '@controller/lib/site-studio/context'
import { installedBySetup } from '@controller/lib/site-studio/setup'

export const dynamic = 'force-dynamic'

// The owner's AI Site Studio (onboarding "Your site" step): the session, what is still free, and the store details
// the wizard already has, and whether AI generation is available now (`?fresh=1` checks again). The session first
// takes any Store-step change (no AI runs). `?setup=1`, while the store is set up: no session when its setup won't
// install this site. `quote`: what the site design costs the owner (paid for in Your site); from abroad while online
// payment there is off, the design is promised free instead, built once the store is approved. A design order still
// open is looked up first: paid with the tab closed, it is settled here.
export async function GET(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  const fresh = request.nextUrl.searchParams.get('fresh') === '1'
  if (studioProductOf(request) === 'showcase') return NextResponse.json(await showcaseStudioState(owner.id, studioSiteOf(request), { fresh }))
  const [session, store, available] = await Promise.all([getStudioSession(owner.id), studioStoreContext(owner.id), studioAiAvailable({ fresh })])
  const setup = request.nextUrl.searchParams.get('setup') === '1'
  const hidden = !!session && setup && !(await installedBySetup(session))
  let current = session && !hidden ? await syncStudioStore(session, store).catch(() => session) : null
  if (setup) return NextResponse.json({ ...studioView(current), store, ai: { available } })
  if (current?.design_payments?.some(p => !p.payment)) current = (await reconcileDesignOrders(current).catch(() => null)) ?? current
  const quote = await designQuote(owner.id, current)
  if (current && quote.pay === 'ask' && allowanceOf(current).payFirst) current = (await promiseFreeDesign(current.id).catch(() => null)) ?? current
  return NextResponse.json({ ...studioView(current), store, ai: { available }, quote })
}
