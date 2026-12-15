import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard, paging, UUID } from '@controller/lib/ecom-campaigns/api'
import { addSuppression, listSuppressions, removeSuppression, SUPPRESSION_REASONS, type SuppressionReason } from '@controller/lib/ecom-campaigns/suppression'

export const dynamic = 'force-dynamic'

// The global unsubscribe list every ecom campaign send honours.
// GET ?q&limit&offset → { rows, total }. POST { values: "a@b.com\n+9198…", reason? } → { added, invalid }. DELETE ?id=<id>.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await listSuppressions(paging(req)))
  } catch (e) {
    return failure(e, 'list suppressions')
  }
}

export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const b = await body(req)
    const values = (typeof b.values === 'string' ? b.values : '').split(/[\n,;]+/).map((v: string) => v.trim()).filter(Boolean).slice(0, 1000)
    if (!values.length) return NextResponse.json({ error: 'Enter at least one email or phone' }, { status: 400 })
    const reason: SuppressionReason = SUPPRESSION_REASONS.includes(b.reason) ? b.reason : 'manual'
    let added = 0
    const invalid: string[] = []
    for (const v of values) {
      if (await addSuppression(v, reason, 'controller', me.userId)) added++
      else invalid.push(v)
    }
    return NextResponse.json({ added, invalid: invalid.slice(0, 50) })
  } catch (e) {
    return failure(e, 'add suppressions')
  }
}

export async function DELETE(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const id = req.nextUrl.searchParams.get('id') ?? ''
    if (!UUID.test(id) || !(await removeSuppression(id))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return failure(e, 'remove suppression')
  }
}
