import type { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, calendarWeek, formatNumber } from '@jeffi/i18n'
import { numStr, rs } from '@/components/admin/kit/format'
import { fillPrices, type PostPrice } from '@/lib/social/post-price'
import type { Tone } from '@/components/admin/channels/ui'

type T = ReturnType<typeof useTranslations>

export const PLATFORMS = ['fb', 'ig', 'ig_reel', 'gbp', 'youtube', 'pinterest', 'linkedin', 'x'] as const
export type Platform = (typeof PLATFORMS)[number]

export const PLATFORM_LABEL: Record<Platform, string> = {
  fb: 'Facebook',
  ig: 'Instagram',
  ig_reel: 'Instagram Reel',
  gbp: 'Business Profile',
  youtube: 'YouTube Short',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
  x: 'X',
}

export const PLATFORM_NETWORK: Record<Platform, string> = {
  fb: 'facebook',
  ig: 'instagram',
  ig_reel: 'instagram',
  gbp: 'gbp',
  youtube: 'youtube',
  pinterest: 'pinterest',
  linkedin: 'linkedin',
  x: 'x',
}

// Media each platform must carry; a Reel needs a video though its network (Instagram) needs an image.
export const PLATFORM_REQUIRES: Partial<Record<Platform, { image?: boolean; video?: boolean }>> = {
  ig: { image: true },
  ig_reel: { video: true },
  pinterest: { image: true },
  youtube: { video: true },
}

export const TITLE_PLATFORMS: Platform[] = ['youtube', 'pinterest']

export const label = (p: string) => PLATFORM_LABEL[p as Platform] ?? p

/** The text keys of the calendar's weekdays, by getDay(). */
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

const MONDAY_FIRST: readonly number[] = [1, 2, 3, 4, 5, 6, 0]

/** The posts calendar's week: an Indian store's starts on Monday here, any other's as its country's calendars do. */
export const postsWeek = (region?: { country: string; isIndia: boolean }): readonly number[] =>
  region && !region.isIndia ? calendarWeek(region.country) : MONDAY_FIRST

export const NETWORK_LABEL: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  gbp: 'Business Profile',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
  x: 'X',
}

export interface NetworkInfo {
  network: string
  label: string
  status: string
  target: string | null
  tokenExpiry: string | null
  /** How a non-Meta network was connected. */
  via: 'manual' | 'signin' | null
  /** A manual connection carries the store's own app for refreshes. */
  ownApp: boolean
  configured: boolean
  redirectUri: string | null
  limits: { caption: number; title?: number; hashtags?: number }
  requires: { image?: boolean; video?: boolean }
  features: { insights: boolean; inbox: boolean; reply: boolean }
}

export interface Post {
  id: string
  group_id: string | null
  platform: Platform
  caption: string | null
  hashtags: string | null
  title: string | null
  link_url: string | null
  image_url: string | null
  image_urls: string[] | null
  video_url: string | null
  product_tags?: { productId: string; name?: string | null; imageUrl?: string | null; x?: number; y?: number; slide?: number }[] | null
  scheduled_at: string
  status: 'draft' | 'pending' | 'publishing' | 'posted' | 'failed' | 'cancelled'
  approval_status: 'none' | 'pending' | 'approved' | 'rejected'
  attempts: number
  last_error: string | null
  next_attempt_at: string | null
  posted_id: string | null
  permalink: string | null
  source: string | null
  impressions?: number | null
  reach?: number | null
  likes?: number | null
  comments?: number | null
  shares?: number | null
  saves?: number | null
  clicks?: number | null
  video_views?: number | null
}

/** A Meta campaign that promotes a published post (GET /api/admin/social-posts/promotions). */
export interface PostPromotion {
  id: string
  postId: string
  platform: string
  campaignId: string
  objective: string | null
  status: string
  spend: number
  impressions: number
  reach: number
  clicks: number
  results: number
  resultType: string | null
  metricsAt: string | null
}

export interface Template {
  id: string
  name: string
  caption: string
  hashtags: string | null
}

export const STATUS_TONE: Record<string, Tone> = {
  draft: 'muted',
  pending: 'blue',
  publishing: 'amber',
  posted: 'green',
  failed: 'red',
  cancelled: 'muted',
}

export const APPROVAL_TONE: Record<string, Tone> = { pending: 'amber', approved: 'green', rejected: 'red' }

/** A post or approval status in the reader's language, else the raw code. */
// i18n-keys: admin.marketing.socialPosts.status.*
export const statusLabel = (t: T, s: string) => (t.has(`socialPosts.status.${s}`) ? t(`socialPosts.status.${s}`) : s)

export const EDITABLE = new Set(['draft', 'pending', 'failed', 'cancelled'])

/** Local calendar day of a date, for grouping posts. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** Posts that share a group (one compose to several networks) together, in input order. */
export function groupPosts(posts: Post[]): Post[][] {
  const out = new Map<string, Post[]>()
  for (const p of posts) {
    const k = p.group_id ?? p.id
    const g = out.get(k)
    if (g) g.push(p)
    else out.set(k, [p])
  }
  return [...out.values()]
}

/** ISO string to the DateTimePicker's local 'YYYY-MM-DDTHH:mm'. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)

export const hashtagCount = (s: string) => (s.match(/#[^\s#]+/g) ?? []).length

/** Fills the template placeholders the autopost job also uses. */
export function fillTemplate(tpl: string, p: (PostPrice & { name: string; url: string }) | null, currency?: string, from?: string): string {
  if (!p) return tpl
  // "Rs 1,234" in India, as the autopost job writes it; the store's sign abroad.
  const price = (v: number) => (!currency || currency === DEFAULT_CURRENCY ? `Rs ${numStr(Math.round(v))}` : rs(v, currency))
  return fillPrices(tpl.replace(/\{name\}/g, p.name), p, price, from).replace(/\{url\}/g, p.url)
}

export function metricsLine(p: Post, t: T): string {
  const parts: [string, number | null | undefined][] = [
    ['impressions', p.impressions],
    ['reach', p.reach],
    ['likes', p.likes],
    ['comments', p.comments],
    ['shares', p.shares],
    ['saves', p.saves],
    ['clicks', p.clicks],
    ['views', p.video_views],
  ]
  // i18n-keys: admin.marketing.socialPosts.metrics.*
  return parts
    .filter(([, v]) => v != null)
    .map(([k, v]) => t(`socialPosts.metrics.${k}`, { count: formatNumber(Number(v)) }))
    .join(' / ')
}
