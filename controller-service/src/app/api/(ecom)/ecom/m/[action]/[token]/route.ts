import { NextRequest, NextResponse } from 'next/server'
import { maskDestination, recordClick, recordOpen, unsubscribe, unsubscribeTarget, verifyClick } from '@controller/lib/ecom-campaigns/tracking'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'

export const dynamic = 'force-dynamic'

// gate: public on purpose. Links in ecom campaign messages, keyed by an unguessable per-recipient token:
// o = open pixel, c = signed click redirect (no open redirect), u = unsubscribe page (GET shows it, POST unsubscribes,
// which is also the List-Unsubscribe one-click target).

type Ctx = { params: Promise<{ action: string; token: string }> }

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
const none = (everything?: boolean) => (everything ? 'gets no more messages or calls from Jeffi Commerce.' : 'gets no more marketing from Jeffi Commerce.')
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function page(title: string, inner: string, status = 200): NextResponse {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f6f7f9;color:#111827">
<main style="max-width:440px;margin:12vh auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px">
<p style="margin:0 0 6px;font-size:13px;color:#6b7280">Jeffi Commerce</p><h1 style="margin:0 0 12px;font-size:20px">${esc(title)}</h1>${inner}</main></body></html>`
  return new NextResponse(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } })
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const { action, token } = await params
  if (action === 'o') {
    await recordOpen(token).catch(() => {})
    return new NextResponse(PIXEL, { headers: { 'content-type': 'image/gif', 'cache-control': 'no-store, max-age=0' } })
  }
  if (action === 'c') {
    const url = req.nextUrl.searchParams.get('u') ?? ''
    if (!verifyClick(token, url, req.nextUrl.searchParams.get('s') ?? '')) return NextResponse.redirect(ecomOrigin(), 302)
    await recordClick(token).catch(() => {})
    return NextResponse.redirect(url, 302)
  }
  if (action === 'u') {
    const t = await unsubscribeTarget(token).catch(() => null)
    if (!t) return page('Link not recognised', '<p style="margin:0;line-height:1.5">This unsubscribe link is not valid. Reply to any of our emails and we will remove you.</p>', 404)
    if (t.unsubscribed) return page('You are unsubscribed', `<p style="margin:0;line-height:1.5">${esc(maskDestination(t.destination))} ${none(t.everything)}</p>`)
    return page(
      'Unsubscribe?',
      `<p style="margin:0 0 18px;line-height:1.5">${t.everything ? `Stop all messages and calls from Jeffi Commerce to ${esc(maskDestination(t.destination))}?` : `Stop marketing messages from Jeffi Commerce to ${esc(maskDestination(t.destination))}? Messages about your account still arrive.`}</p>
<form method="post"><button type="submit" style="background:#111827;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:15px;cursor:pointer">Unsubscribe</button></form>`
    )
  }
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const { action, token } = await params
  if (action !== 'u') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const t = await unsubscribe(token).catch(() => null)
  if (!t) return page('Link not recognised', '<p style="margin:0;line-height:1.5">This unsubscribe link is not valid.</p>', 404)
  if (t.test) return page('Test send', '<p style="margin:0;line-height:1.5">This was a test message, so nothing changed.</p>')
  return page('You are unsubscribed', `<p style="margin:0;line-height:1.5">${esc(maskDestination(t.destination))} ${none(t.everything)}</p>`)
}
