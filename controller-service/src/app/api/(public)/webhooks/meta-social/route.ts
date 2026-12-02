import { NextRequest, NextResponse } from 'next/server'
import { verifyMetaSignature } from '@/lib/messaging/meta-graph'
import { findMetaConfig } from '@/lib/catalog/meta'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { syncSocialInbox } from '@/lib/social/jobs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Page and Instagram events from the platform Meta app for stores' connected Pages (feed, messages). GET is the
// subscribe handshake; POST is signed with the app secret. A comment event refreshes that store's Social inbox;
// Direct messages are read live in the admin, so a message event needs no sync. Always 200 once the signature holds.

const SYNC_GAP_MS = 30_000
const lastSync = new Map<string, number>()

export async function GET(request: NextRequest) {
  const verifyToken = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim()
  if (!verifyToken) return new NextResponse('Not configured', { status: 404 })
  const q = request.nextUrl.searchParams
  if (q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === verifyToken) {
    return new NextResponse(q.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new NextResponse('Forbidden', { status: 403 })
}

/** Whether the entry carries a comment (Page feed change, or an Instagram comments / mentions change). */
function hasCommentEvent(entry: any): boolean {
  return (Array.isArray(entry?.changes) ? entry.changes : []).some(
    (c: any) => c?.field === 'comments' || c?.field === 'mentions' || (c?.field === 'feed' && c?.value?.item === 'comment')
  )
}

/** The store that connected this Page or Instagram account; null for the flagship. */
async function storeFor(id: string): Promise<{ found: boolean; tenantId: string | null }> {
  const r = await controlPlanePool().query(
    `SELECT tenant_id FROM tenant_social_accounts WHERE provider IN ('facebook','instagram') AND (page_id = $1 OR ig_user_id = $1) LIMIT 1`,
    [id]
  )
  if (!r.rows[0]) return { found: false, tenantId: null }
  const t = String(r.rows[0].tenant_id)
  return { found: true, tenantId: t === PLATFORM_TENANT_ID ? null : t }
}

export async function POST(request: NextRequest) {
  const appSecret = (await findMetaConfig(null, 'platform').catch(() => null))?.appSecret
  if (!appSecret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  const raw = await request.text()
  if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'), appSecret)) return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })

  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  if (body?.object !== 'page' && body?.object !== 'instagram') return NextResponse.json({ ok: true })
  for (const entry of Array.isArray(body.entry) ? body.entry : []) {
    try {
      const id = String(entry?.id ?? '')
      if (!id) continue
      const { found, tenantId } = await storeFor(id)
      if (!found) continue
      if (!hasCommentEvent(entry)) continue
      const key = tenantId ?? PLATFORM_TENANT_ID
      if (Date.now() - (lastSync.get(key) ?? 0) < SYNC_GAP_MS) continue
      lastSync.set(key, Date.now())
      await syncSocialInbox(tenantId)
    } catch (err) {
      console.error('[meta-social] entry failed', err instanceof Error ? err.message : err)
    }
  }
  return NextResponse.json({ ok: true })
}
