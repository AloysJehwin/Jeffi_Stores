import { ecomOrigin, sitemapXml } from '@controller/lib/ecom/seo'

export const dynamic = 'force-dynamic'

export async function GET() {
  return new Response(sitemapXml(await ecomOrigin()), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
