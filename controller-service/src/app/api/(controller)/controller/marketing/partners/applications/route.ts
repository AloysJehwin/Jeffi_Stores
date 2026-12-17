import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { approveApplication, rejectApplication } from '@controller/lib/partners/admin'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST { id, action: 'approve' | 'reject' } → approve creates the partner (terms copied from the config), links the owner and mails the applicant.
export async function POST(req: NextRequest) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  const b = await req.json().catch(() => null)
  if (!b || typeof b.id !== 'string' || !UUID.test(b.id) || (b.action !== 'approve' && b.action !== 'reject')) return NextResponse.json({ error: 'An application and an action are required' }, { status: 400 })
  try {
    const r = b.action === 'approve' ? await approveApplication(b.id, me.email) : await rejectApplication(b.id, me.email)
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
  } catch (e) {
    console.error('[partners] review failed:', e)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
