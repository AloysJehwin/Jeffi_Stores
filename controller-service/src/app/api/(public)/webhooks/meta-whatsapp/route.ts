import { NextRequest, NextResponse } from 'next/server'
import { metaWhatsAppEnv, verifyMetaSignature } from '@/lib/messaging/meta-graph'
import { handleMetaEntry } from '@controller/lib/messaging/meta-webhook'
import { bodyEventId } from '@/lib/reliability/inbox'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Meta's WhatsApp Cloud API webhook for the stores' own numbers (the platform Meta app, the WhatsApp page). GET is the
// subscribe handshake; POST is signed with that app's secret. Always 200 once the signature holds: Meta retries a non-200
// and disables a webhook that keeps failing, and every handler is idempotent on the message id anyway.

export async function GET(request: NextRequest) {
  const { verifyToken } = await metaWhatsAppEnv()
  if (!verifyToken) return new NextResponse('Not configured', { status: 404 })
  const q = request.nextUrl.searchParams
  if (q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === verifyToken) {
    return new NextResponse(q.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new NextResponse('Forbidden', { status: 403 })
}

export async function POST(request: NextRequest) {
  const { appSecret } = await metaWhatsAppEnv()
  if (!appSecret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  const raw = await request.text()
  if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'), appSecret)) return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })

  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  if (body?.object !== 'whatsapp_business_account') return NextResponse.json({ ok: true })
  const ok = () => NextResponse.json({ ok: true })
  return inWebhookInbox({ provider: 'meta-whatsapp', eventId: bodyEventId(raw), payload: raw }, async failed => {
    for (const entry of Array.isArray(body.entry) ? body.entry : []) {
      try {
        await handleMetaEntry(entry)
      } catch (err) {
        console.error('[meta-whatsapp] entry failed', err instanceof Error ? err.message : err)
        failed(err)
      }
    }
    return ok()
  }, { duplicate: ok, inFlight: ok })
}
