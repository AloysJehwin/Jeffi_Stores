import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { controllerApi } from '@/lib/i18n/api-text'
import { keptDays } from '@controller/lib/marketing/new-stores/days'
import { isSpan } from '@controller/lib/marketing/new-stores/model'
import { saveSettings, SettingsError, settingsPatch } from '@controller/lib/marketing/new-stores/settings'
import { newStoresView } from '@controller/lib/marketing/new-stores/view'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Marketing > New stores. GET ?span=today|week|all → the numbers and the goal; GET ?days=<page> → the kept evenings.
export async function GET(req: NextRequest) {
  const me = await requireController(req, 'marketing:read')
  if (me instanceof NextResponse) return me
  const sp = req.nextUrl.searchParams
  const days = sp.get('days')
  const span = sp.get('span') ?? 'today'
  if (days !== null ? !/^[1-9]\d{0,3}$/.test(days) : !isSpan(span)) return NextResponse.json({ error: 'Unknown period' }, { status: 400 })
  try {
    return NextResponse.json(days !== null ? await keptDays(Number(days)) : await newStoresView(span as Parameters<typeof newStoresView>[0], hasControllerScope(me, 'marketing:write')))
  } catch (e) {
    console.error('[controller/marketing/new-stores]', e)
    return NextResponse.json({ error: await controllerApi('failedToLoadAnalytics') }, { status: 500 })
  }
}

// PATCH { goal?, mail? } → both as they now are; a refusal names its reason in `code`.
export async function PATCH(req: NextRequest) {
  const me = await requireController(req, 'marketing:write')
  if (me instanceof NextResponse) return me
  const patch = settingsPatch.safeParse(await req.json().catch(() => null))
  if (!patch.success) return NextResponse.json({ error: 'Check the values' }, { status: 400 })
  try {
    return NextResponse.json(await saveSettings(patch.data, me.userId))
  } catch (e) {
    if (e instanceof SettingsError) return NextResponse.json({ error: 'Check the values', code: e.code }, { status: 409 })
    console.error('[controller/marketing/new-stores] save', e)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
