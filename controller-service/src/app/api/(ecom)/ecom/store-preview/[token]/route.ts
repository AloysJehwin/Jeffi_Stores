import { NextRequest, NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { noteOpened, removeForShop } from '@controller/lib/store-preview/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// A preview's visitor: `open` counts the visit, `remove` deletes the preview for the shop. The link is the key, there
// is no sign-in. The token is never logged.

/** Only the preview's own page posts here. */
function fromPage(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  if (!origin || origin === 'null') return true
  let from = ''
  try {
    from = new URL(origin).host
  } catch {}
  return [request.headers.get('x-forwarded-host'), request.headers.get('host')].filter(Boolean).includes(from)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!fromPage(request)) return NextResponse.json({ error: await controllerApi('notAllowed') }, { status: 403 })
  const { token } = await params
  const body = (await request.json().catch(() => null)) as { action?: unknown } | null
  const act = body?.action === 'open' ? noteOpened : body?.action === 'remove' ? removeForShop : null
  if (!act) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  try {
    if (await act(token)) return NextResponse.json({ ok: true })
    return NextResponse.json({ error: 'No such preview' }, { status: 404 })
  } catch (e) {
    console.error('[store-preview] action failed:', (e as Error)?.message || e)
    return NextResponse.json({ error: 'That did not work. Please try again.' }, { status: 500 })
  }
}
