import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { hasControllerScope, type ControllerScope } from '@/lib/controller-auth/roles'
import { checkLayout, isAreaKey } from '@/lib/dashboards/layout'
import { controllerApi } from '@/lib/i18n/api-text'
import { deleteLayout, getLayouts, publishLayout, saveLayout } from '@controller/lib/widget-layouts/store'

export const dynamic = 'force-dynamic'

// The console's adjustable cards: every member arranges their own (a self-service path in controller-auth/roles);
// the team's default needs team:write, which administrators always hold. Saving is a change, so it asks for the
// same fresh confirmation as any other.
const PUBLISH: ControllerScope = 'team:write'

export async function GET(req: NextRequest) {
  const s = await requireController(req, null) // gate: any member; own rows and the team default only
  if (s instanceof NextResponse) return s
  try {
    return NextResponse.json({ ...(await getLayouts('staff', s.userId)), canPublish: hasControllerScope(s, PUBLISH) })
  } catch (err) {
    console.error('[widget-layouts] load', (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const s = await requireController(req, null) // gate: own row; the team default checks team:write below
  if (s instanceof NextResponse) return s
  const body = await req.json().catch(() => null)
  const layout = checkLayout(body?.layout)
  if (!isAreaKey(body?.area) || !layout) return NextResponse.json({ error: await controllerApi('invalidBody') }, { status: 400 })
  const team = body.store === true
  if (team && !hasControllerScope(s, PUBLISH)) return NextResponse.json({ error: await controllerApi('notAllowed') }, { status: 403 })
  try {
    if (team) await publishLayout('staff', s.userId, body.area, layout)
    else await saveLayout('staff', s.userId, body.area, layout)
    return NextResponse.json({ ok: true, layout })
  } catch (err) {
    console.error('[widget-layouts] save', (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}

// ?area=<key>: back to the default for me; &store=1 removes the team default.
export async function DELETE(req: NextRequest) {
  const s = await requireController(req, null) // gate: own row; the team default checks team:write below
  if (s instanceof NextResponse) return s
  const area = req.nextUrl.searchParams.get('area')
  if (!isAreaKey(area)) return NextResponse.json({ error: await controllerApi('invalidBody') }, { status: 400 })
  const team = req.nextUrl.searchParams.get('store') === '1'
  if (team && !hasControllerScope(s, PUBLISH)) return NextResponse.json({ error: await controllerApi('notAllowed') }, { status: 403 })
  try {
    if (team) await publishLayout('staff', s.userId, area, null)
    else await deleteLayout('staff', s.userId, area)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[widget-layouts] reset', (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}
