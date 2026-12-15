import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { audienceStats, cleanRules, RuleError } from '@controller/lib/ecom-campaigns/segments'

export const dynamic = 'force-dynamic'

// GET ?datasets=<id,id>&rules=<json> → { stats: { total, email, phone, opted_in, opted_out, suppressed, sample } }: the audience as the
// rules stand, unsaved. A GET so the editor can count as you type without a step-up.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const sp = req.nextUrl.searchParams
    const ids = (sp.get('datasets') ?? '').split(',').filter(Boolean).slice(0, 50)
    let rules: unknown
    try {
      rules = JSON.parse(sp.get('rules') || '{}')
    } catch {
      throw new RuleError('The rules are not valid JSON')
    }
    return NextResponse.json({ stats: await audienceStats(ids, cleanRules(rules)) })
  } catch (e) {
    return failure(e, 'preview segment')
  }
}
