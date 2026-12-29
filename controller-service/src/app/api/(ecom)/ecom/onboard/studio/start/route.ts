import { NextRequest, NextResponse } from 'next/server'
import { cleanAnswers } from '@/lib/site/studio'
import { aiUnavailable, fail, readJson, showcaseElsewhere, studioOwner, studioProductOf, studioView } from '@controller/lib/site-studio/http'
import { buildRunning, getStudioSession, startStudioSession, updateStudioSession } from '@controller/lib/site-studio/sessions'
import { studioStoreAnswers, studioStoreContext } from '@controller/lib/site-studio/context'

export const dynamic = 'force-dynamic'

// Opens the owner's studio (or, with `restart`, clears it back to the brief), with the answers the wizard already
// knows filled in: the store's name, what it sells, its logo, tagline and story, contacts and social links.
export async function POST(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  if (studioProductOf(request) === 'showcase') return showcaseElsewhere()
  const down = await aiUnavailable()
  if (down) return down
  const body = (await readJson(request)) ?? {}
  const restart = body.restart === true
  const current = await getStudioSession(owner.id)
  if (restart && current && buildRunning(current)) return fail('Your site is being built. Wait for it to finish first.', 409)
  let session = await startStudioSession(owner.id, restart)
  if (!Object.keys(session.answers ?? {}).length) {
    const store = await studioStoreContext(owner.id)
    const given = typeof body.prefill === 'object' && body.prefill ? (body.prefill as Record<string, unknown>) : {}
    const answers = cleanAnswers({
      sell: store.categories.join(', '),
      ...studioStoreAnswers(store),
      ...given,
    })
    session = (await updateStudioSession(session.id, { answers: answers as unknown as Record<string, unknown> })) ?? session
  }
  return NextResponse.json(await studioView(session))
}
