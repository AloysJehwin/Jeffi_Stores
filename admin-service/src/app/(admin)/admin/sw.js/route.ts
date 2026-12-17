import { adminServiceWorkerSource } from '@/lib/admin/pwa'

export const dynamic = 'force-dynamic'

export async function GET() {
  return new Response(adminServiceWorkerSource(), {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-cache',
    },
  })
}
