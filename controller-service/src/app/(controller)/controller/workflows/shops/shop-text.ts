import type { ShopWay } from '@controller/lib/outreach/shops/contact-rules'
import type { ShopRow } from '@controller/lib/outreach/shops/model'
import { regionOf } from '@controller/lib/outreach/shops/regions'

export const WAY_TONE: Record<ShopWay, 'green' | 'amber'> = { call: 'green', mail: 'green', mail_check: 'amber' }
export const siteHost = (url: string) => new URL(url).hostname.replace(/^www\./, '')
export const shopPlace = (s: ShopRow) => [s.city, regionOf(s.region)?.name].filter(Boolean).join(', ')
