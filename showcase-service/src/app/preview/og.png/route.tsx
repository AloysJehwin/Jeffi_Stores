import { NextRequest } from 'next/server'
import { loadPreview } from '@showcase/lib/preview'
import { siteOrigin } from '@showcase/lib/site'
import { shareImage } from '@showcase/lib/share-image'

export const dynamic = 'force-dynamic'

// The share card of a site that is not live yet (/preview/og.png?t=<token>): only with a valid preview token on the
// site's own host, as the preview page itself; 404 for a bad or run-out token. Never cached or indexed.

export async function GET(req: NextRequest) {
  const host = req.headers.get('host') ?? req.headers.get('x-forwarded-host') ?? ''
  const p = await loadPreview(req.nextUrl.searchParams.get('t'), host)
  if (p.kind !== 'ok') return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return shareImage(p.site, await siteOrigin(), 'no-store')
}
