import { NextRequest, NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { getPerson } from '@controller/lib/owner-support/inbox'
import { isUuid } from '@controller/lib/owner-support/incidents/schemas'
import { matchesFor, suggestions } from '@controller/lib/owner-support/incidents/suggest'
import type { SuggestionsResponse } from '@controller/lib/owner-support/incidents/types'

export const dynamic = 'force-dynamic'

/**
 * Several people writing about the same thing lately. With ?c=<conversation>: what that person last wrote and sent, and
 * the open incidents closest to it, to add their report to one instead of opening another.
 */
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const c = request.nextUrl.searchParams.get('c')
  if (c === null) return NextResponse.json({ suggestions: await suggestions(), matches: [], said: null, media: [] } satisfies SuggestionsResponse)
  const person = isUuid(c) ? await getPerson(c) : null
  if (!person) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  return NextResponse.json({ suggestions: [], ...(await matchesFor(person)) } satisfies SuggestionsResponse)
}
