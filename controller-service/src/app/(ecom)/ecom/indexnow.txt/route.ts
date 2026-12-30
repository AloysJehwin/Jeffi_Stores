import { INDEXNOW_KEY } from '@controller/lib/ecom/seo'

// The key file IndexNow checks before it takes our addresses (infra/scripts/indexnow.mjs sends them).
export const dynamic = 'force-static'

export function GET() {
  return new Response(INDEXNOW_KEY, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
