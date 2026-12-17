import { adminManifest } from '@/lib/admin/pwa'

// Per store, so never prerendered. The browser fetches it with the client certificate and session cookie
// (the layout's link is crossorigin="use-credentials"); middleware serves it without a session.
export const dynamic = 'force-dynamic'

export async function GET() {
  return new Response(JSON.stringify(await adminManifest()), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' },
  })
}
