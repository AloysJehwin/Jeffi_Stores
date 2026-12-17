import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { isLocale } from '@jeffi/i18n'
import { failure } from '@controller/lib/ecom-campaigns/api'
import { previewReminder } from '@controller/lib/onboarding-reminders/content'

export const dynamic = 'force-dynamic'

// GET ?number=1|2&locale=en|hi|… → { subject, html }: the email as an owner would get it, with a sample owner. Nothing is sent.
export async function GET(req: NextRequest) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  try {
    const s = req.nextUrl.searchParams
    const locale = s.get('locale')
    if (!isLocale(locale)) return NextResponse.json({ error: 'Unknown language' }, { status: 400 })
    return NextResponse.json(await previewReminder(s.get('number') === '2' ? 2 : 1, locale))
  } catch (e) {
    return failure(e, 'onboarding reminder preview')
  }
}
