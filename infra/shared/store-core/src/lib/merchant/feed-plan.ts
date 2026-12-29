import 'server-only'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import { INDIA_PLAN, feedTarget, homeZone, type FeedPlan, type FeedTarget } from './feed-target'

/** The store's feed target; India's while its region can't be read. */
export async function loadFeedTarget(): Promise<FeedTarget> {
  return feedTarget(await getStoreRegion().catch(() => INDIA_REGION))
}

/** The target and, abroad, what prices each item's delivery. Zones that can't be read leave the items without a
 *  delivery line instead of failing the feed. */
export async function loadFeedPlan(): Promise<FeedPlan> {
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  if (region.isIndia) return INDIA_PLAN
  const [zones, values] = await Promise.all([loadShippingZones().catch(() => []), getBusinessValues()])
  return { target: feedTarget(region), abroad: { zone: homeZone(zones, region.country), defaultGrams: values.defaultProductWeightG } }
}
