import { NextRequest, NextResponse } from 'next/server'
import { isLocale } from '@jeffi/i18n'
import { body, failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { testSend } from '@controller/lib/ecom-campaigns/engine'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// POST { step, email?, phone?, locale? } → { results: [{ channel, to, status, reason? }] }: the step to the operator's own address or number, recorded as a test send.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const b = await body(req)
    const step = Number.isInteger(b.step) ? b.step : 0
    const results = await testSend((await params).id, step, { email: typeof b.email === 'string' ? b.email : undefined, phone: typeof b.phone === 'string' ? b.phone : undefined, locale: isLocale(b.locale) ? b.locale : undefined })
    return NextResponse.json({ results })
  } catch (e) {
    if (e instanceof Error && e.message === 'Unknown step') return NextResponse.json({ error: e.message }, { status: 400 })
    return failure(e, 'test send')
  }
}
