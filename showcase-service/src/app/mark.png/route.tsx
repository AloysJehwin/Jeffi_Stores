import { currentSite } from '@showcase/lib/site'
import { servedLive } from '@showcase/lib/preview'
import { markImage } from '@showcase/lib/mark-image'

export const dynamic = 'force-dynamic'

// The live site's home-screen icon when it has no logo: its mark at 180x180 (seo.ts links it with the site's version).
// 404 unless the site is live.

export async function GET() {
  const site = await currentSite().catch(() => null)
  if (!site || !servedLive(site)) return new Response('Not found', { status: 404 })
  return markImage(site, 'public, max-age=3600, s-maxage=3600')
}
