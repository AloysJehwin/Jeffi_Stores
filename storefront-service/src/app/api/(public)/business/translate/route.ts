import { NextRequest, NextResponse } from 'next/server'
import { authenticateBusiness } from '@/lib/auth/jwt'
import { onDemandQuery, onDemandSource, translateOnDemand } from '@/lib/i18n/content/on-demand'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// GET ?kind=&id=&locale= : the store's note or message on the buyer's own RFQ, in the buyer's language, on request.
async function get(request: NextRequest) {
  const user = await authenticateBusiness(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = onDemandQuery(new URL(request.url).searchParams)
  if (!q) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const source = await onDemandSource(q.kind, q.id)
  if (!source || source.buyer !== user.userId) return NextResponse.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })
  const text = await translateOnDemand(source.text, q.locale)
  if (!text) return NextResponse.json({ error: "Couldn't translate this text" }, { status: 502 })
  return NextResponse.json({ text })
}

export const GET = withApiErrors(get)
