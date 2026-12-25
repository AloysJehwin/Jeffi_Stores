import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { checkLayout, isAreaKey } from '@/lib/dashboards/layout'
import { controllerApi } from '@/lib/i18n/api-text'
import { deleteLayout, getLayouts, saveLayout } from '@controller/lib/widget-layouts/store'

export const dynamic = 'force-dynamic'

// The owner portal's adjustable cards: the signed-in owner's own layouts, one set across all their stores. A default
// for every owner (actor_id NULL) is read too; owners never write one.

const ownerOf = async (req: NextRequest) => resolveOwnerSession((await cookies()).get(OWNER_COOKIE)?.value, extractSessionSignals(req)).catch(() => null)

export async function GET(req: NextRequest) {
  const owner = await ownerOf(req)
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })
  try {
    return NextResponse.json({ ...(await getLayouts('owner', owner.id)), canPublish: false })
  } catch (err) {
    console.error('[widget-layouts] owner load', (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const owner = await ownerOf(req)
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })
  const body = await req.json().catch(() => null)
  const layout = checkLayout(body?.layout)
  if (!isAreaKey(body?.area) || !layout) return NextResponse.json({ error: await controllerApi('invalidBody') }, { status: 400 })
  if (body.store === true) return NextResponse.json({ error: await controllerApi('notAllowed') }, { status: 403 })
  try {
    await saveLayout('owner', owner.id, body.area, layout)
    return NextResponse.json({ ok: true, layout })
  } catch (err) {
    console.error('[widget-layouts] owner save', (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}

// ?area=<key>: back to the page's own cards.
export async function DELETE(req: NextRequest) {
  const owner = await ownerOf(req)
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })
  const area = req.nextUrl.searchParams.get('area')
  if (!isAreaKey(area)) return NextResponse.json({ error: await controllerApi('invalidBody') }, { status: 400 })
  if (req.nextUrl.searchParams.get('store') === '1') return NextResponse.json({ error: await controllerApi('notAllowed') }, { status: 403 })
  try {
    await deleteLayout('owner', owner.id, area)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[widget-layouts] owner reset', (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}
