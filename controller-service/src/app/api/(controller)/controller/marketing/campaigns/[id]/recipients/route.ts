import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard, paging } from '@controller/lib/ecom-campaigns/api'
import { listRecipients } from '@controller/lib/ecom-campaigns/insights'

export const dynamic = 'force-dynamic'

// GET ?status&channel&step&q&tests=1&limit&offset → { rows, total }: per-recipient results.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const s = req.nextUrl.searchParams
    const { limit, offset, q } = paging(req)
    const step = s.get('step')
    return NextResponse.json(
      await listRecipients((await params).id, {
        status: s.get('status') ?? undefined, channel: s.get('channel') ?? undefined, step: step === null || step === '' ? null : Number(step),
        q, tests: s.get('tests') === '1', limit, offset,
      })
    )
  } catch (e) {
    return failure(e, 'recipients')
  }
}
