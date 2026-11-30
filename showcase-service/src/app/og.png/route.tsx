import { currentSite, siteOrigin } from '@showcase/lib/site'
import { servedLive } from '@showcase/lib/preview'
import { shareImage } from '@showcase/lib/share-image'

export const dynamic = 'force-dynamic'

// The live site's 1200x630 share card (og:image / twitter image, the WhatsApp link card). 404 unless the site is
// live: a draft's card is only at /preview/og.png with its link's token.

export async function GET() {
  const site = await currentSite().catch(() => null)
  if (!site || !servedLive(site)) return new Response('Not found', { status: 404 })
  return shareImage(site, await siteOrigin(), 'public, max-age=300, s-maxage=300')
}
