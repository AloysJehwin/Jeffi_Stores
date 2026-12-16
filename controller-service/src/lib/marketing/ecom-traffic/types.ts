import type { Attention, FunnelStep, PeriodInfo } from '@/lib/traffic/types'

// Response shapes of Marketing > Traffic (GET /api/controller/marketing/traffic?tab=…): the Showcase analytics tabs over
// ecom.jeffistores.in's own visits. A visit "converts" when it signed up; the funnel runs on to a paid subscription.

export const ECOM_TRAFFIC_TABS = ['overview', 'acquisition', 'behaviour', 'funnel', 'audience', 'realtime'] as const
export type EcomTrafficTab = (typeof ECOM_TRAFFIC_TABS)[number]

export function parseEcomTrafficTab(v: string | null | undefined): EcomTrafficTab {
  return v && (ECOM_TRAFFIC_TABS as readonly string[]).includes(v) ? (v as EcomTrafficTab) : 'overview'
}

/** A needs-attention item; the page words it from its key and params (title and sub are the English fallback). */
export interface EcomAttention extends Attention {
  params?: Record<string, string | number>
}

export interface EcomTotals {
  visitors: number
  sessions: number
  newVisitors: number
  pageviews: number
  engagedSessions: number
  engagedMs: number
  scrollSum: number
  /** Visits that reached each step or a later one. */
  signups: number
  applied: number
  checkouts: number
  subscribers: number
}

export interface EcomChannelRow {
  channel: string
  label: string
  paid: boolean
  sessions: number
  newVisitors: number
  signups: number
  subscribers: number
}

export interface EcomDrillRow {
  key: string
  sessions: number
  signups: number
  subscribers: number
}

export interface EcomOverview {
  period: PeriodInfo
  current: EcomTotals
  previous: EcomTotals
  trend: { bucket: string; sessions: number; pageviews: number; signups: number }[]
  topSources: EcomChannelRow[]
  topReferrers: EcomDrillRow[]
  topPages: { path: string; views: number; sessions: number }[]
  attention: EcomAttention[]
}

export interface EcomAcquisition {
  period: PeriodInfo
  channels: EcomChannelRow[]
  previousChannels: EcomChannelRow[]
  sourceMedium: EcomDrillRow[]
  campaigns: EcomDrillRow[]
  terms: EcomDrillRow[]
  contents: EcomDrillRow[]
  referrers: EcomDrillRow[]
  paidTrend: { bucket: string; paid: number; organic: number }[]
  totals: { sessions: number; signups: number; subscribers: number; taggedSessions: number }
}

export interface EcomBehaviour {
  period: PeriodInfo
  scroll: { bucket: string; sessions: number }[]
  engagement: { bucket: string; sessions: number }[]
  landing: { path: string; sessions: number; engaged: number; signups: number }[]
  pages: { path: string; views: number; sessions: number }[]
  heatmap: { dow: number; hour: number; views: number }[]
}

export interface EcomFunnelRow {
  key: string
  sessions: number
  signup: number
  applied: number
  checkout: number
  paid: number
}

export interface EcomFunnel {
  period: PeriodInfo
  steps: FunnelStep[]
  byDevice: EcomFunnelRow[]
  byChannel: EcomFunnelRow[]
  /** Started a checkout and did not pay. */
  abandoned: number
}

export interface EcomShareRow {
  key: string
  sessions: number
  signups: number
}

export interface EcomAudience {
  period: PeriodInfo
  devices: EcomShareRow[]
  browsers: EcomShareRow[]
  os: EcomShareRow[]
  newReturning: EcomShareRow[]
  countries: EcomShareRow[]
  regions: EcomShareRow[]
  cities: EcomShareRow[]
  timezones: EcomShareRow[]
  languages: EcomShareRow[]
  screens: EcomShareRow[]
  networks: EcomShareRow[]
}

export interface EcomRealtime {
  at: string
  activeSessions: number
  pageviews: number
  perMinute: { minute: string; views: number }[]
  sessions: {
    sessionId: string
    path: string
    source: string
    channel: string
    device: string
    country: string | null
    pageviews: number
    scroll: number
    signedUp: boolean
    subscribed: boolean
    lastSeen: string
    startedAt: string
  }[]
  sources: { key: string; sessions: number }[]
  events: { type: string; path: string | null; at: string }[]
}

export type EcomTrafficTabData = {
  overview: EcomOverview
  realtime: EcomRealtime
  acquisition: EcomAcquisition
  audience: EcomAudience
  behaviour: EcomBehaviour
  funnel: EcomFunnel
}
