import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { listTemplates } from '@controller/lib/ecom-campaigns/templates'

export const dynamic = 'force-dynamic'

// GET ?channel=whatsapp|sms → { templates: [{ slug, name, category, body, slots, approved, hasButton, languages }] }, approved first.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  const channel = req.nextUrl.searchParams.get('channel')
  if (channel !== 'whatsapp' && channel !== 'sms') return NextResponse.json({ error: 'channel must be whatsapp or sms' }, { status: 400 })
  try {
    return NextResponse.json({ templates: await listTemplates(channel) })
  } catch (e) {
    return failure(e, 'templates')
  }
}
