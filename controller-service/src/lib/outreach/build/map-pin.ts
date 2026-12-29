import { controlPlanePool } from '@/lib/tenant-registry'
import { cleanMapPin } from '@/lib/showcase/clean'
import { readMapPin, resolveMapPin } from '@/lib/showcase/map-link'
import type { ShowcaseBusiness, ShowcaseMapPin } from '@/lib/showcase/types'

// A lead's map link as its place on the page's map: read from the link at once, or, for a short link, looked up in the
// background (3 s at most) and written only while the site still shows that link without a pin.

const pinned = (b: ShowcaseBusiness) => !b.mapUrl || !!cleanMapPin(b.mapPin, b.mapUrl)

/** The business with the pin its map link names by itself. */
export function pinnedNow(b: ShowcaseBusiness): ShowcaseBusiness {
  if (pinned(b)) return b
  const pin = readMapPin(b.mapUrl ?? '')
  return pin ? { ...b, mapPin: pin } : b
}

export async function writeMapPin(siteId: string, link: string, pin: ShowcaseMapPin): Promise<void> {
  await controlPlanePool().query(
    `UPDATE showcase_sites SET business = business || jsonb_build_object('mapPin', $3::jsonb), updated_at = now()
     WHERE id = $1 AND business->>'mapUrl' = $2 AND jsonb_typeof(business->'mapPin') IS DISTINCT FROM 'object'`,
    [siteId, link, JSON.stringify(pin)]
  )
}

/** The pin a short link leads to, found and written after the answer: nothing waits for it. */
export function pinLater(siteId: string, b: ShowcaseBusiness): Promise<void> | null {
  if (pinned(b)) return null
  const link = b.mapUrl ?? ''
  return resolveMapPin(link)
    .then(pin => (pin ? writeMapPin(siteId, link, pin) : undefined))
    .catch(err => console.warn(`[outreach-build] map link not read for ${siteId}: ${err instanceof Error ? err.message : String(err)}`))
}
