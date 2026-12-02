import type { RevenueGroup } from '@controller/lib/overviews/controller-home'

// Chart colours from the controller theme's scales (console-theme.css in store-core), so the Overview follows its palette.
const c = (scale: 'accent' | 'primary' | 'secondary', shade: number) => `rgb(var(--c-${scale}-${shade}))`

export const GROUP_COLOR: Record<RevenueGroup, string> = {
  subscriptions: c('accent', 600),
  usage: c('primary', 500),
  commission: c('accent', 300),
}

export const GROUP_LABEL: Record<RevenueGroup, string> = {
  subscriptions: 'Subscriptions',
  usage: 'Usage',
  commission: 'Commission',
}

export const SERIES_COLORS = [
  c('accent', 600),
  c('primary', 500),
  c('accent', 400),
  c('primary', 700),
  c('accent', 800),
  c('primary', 300),
  c('accent', 200),
  c('secondary', 400),
  c('primary', 900),
  c('accent', 900),
  c('secondary', 300),
]

/** Loaders give changes as fractions; DeltaChip takes a percent. */
export const asPct = (d: number | null | undefined) => (d == null ? null : d * 100)

const CHANNEL_LABEL: Record<string, string> = { sms: 'SMS', whatsapp: 'WhatsApp', email: 'Email', rcs: 'RCS', voice: 'Voice', campaign: 'Campaigns' }
export const channelLabel = (ch: string) => CHANNEL_LABEL[ch] ?? ch.replace(/_/g, ' ').replace(/^\w/, x => x.toUpperCase())

export const capabilityLabel = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, x => x.toUpperCase())
