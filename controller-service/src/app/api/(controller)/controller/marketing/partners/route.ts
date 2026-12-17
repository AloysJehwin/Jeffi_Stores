import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { adminPartnersView } from '@controller/lib/partners/queries'

export const dynamic = 'force-dynamic'

// Marketing > Partners: GET → { applications, partners } (applicants' full details: staff review them).
export async function GET(req: NextRequest) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await adminPartnersView())
  } catch (e) {
    console.error('[partners] list failed:', e)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
