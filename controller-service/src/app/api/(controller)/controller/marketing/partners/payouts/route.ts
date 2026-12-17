import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { recordPayout } from '@controller/lib/partners/admin'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST { partnerId, amountInr, reference, note? } → records the payout and marks the partner's oldest accrued commissions paid, up to the amount.
export async function POST(req: NextRequest) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  const b = await req.json().catch(() => null)
  const amountPaise = Math.round(Number(b?.amountInr) * 100)
  const reference = typeof b?.reference === 'string' ? b.reference.trim().slice(0, 120) : ''
  const note = typeof b?.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null
  if (!b || typeof b.partnerId !== 'string' || !UUID.test(b.partnerId)) return NextResponse.json({ error: 'A partner is required' }, { status: 400 })
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) return NextResponse.json({ error: 'Enter the amount paid' }, { status: 400 })
  if (!reference) return NextResponse.json({ error: 'Enter the payment reference' }, { status: 400 })
  try {
    const r = await recordPayout({ partnerId: b.partnerId, amountPaise, reference, note, paidBy: me.email })
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
  } catch (e) {
    console.error('[partners] payout failed:', e)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
