import { ecomOrigin, robotsTxt } from '@controller/lib/ecom/seo'

export const dynamic = 'force-dynamic'

export async function GET() {
  return new Response(robotsTxt(await ecomOrigin()), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
