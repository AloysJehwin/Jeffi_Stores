'use client'

import { useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { Empty, Section, Table, count, type Col } from '@/components/admin/channels/ui'
import { PALETTE } from '@/components/admin/traffic/charts'
import { GrowDonut } from './charts'
import { rateText, ratio } from '@/components/admin/traffic/shared'
import type { ShowcaseShareRow } from '@/lib/traffic/showcase-types'

export { Change, Note, PointChange, bucketLabel, rateText, ratio } from '@/components/admin/traffic/shared'

/** The 'controller.ecom' translator. */
export type T = ReturnType<typeof useTranslations>

const TARGETS = ['call', 'whatsapp', 'email', 'map', 'social', 'link']
// i18n-keys: controller.ecom.showcase.analytics.targets.*
export const targetLabel = (t: T, target: string) => (TARGETS.includes(target) ? t(`showcase.analytics.targets.${target}`) : target)

// Values the report sends in English.
// i18n-keys: controller.ecom.showcase.analytics.channel.* controller.ecom.showcase.analytics.device.* controller.ecom.showcase.analytics.visitorType.*
const SERVER_LABELS = new Map([
  ['Direct', 'channel.direct'],
  ['Organic search', 'channel.organicSearch'],
  ['Paid search', 'channel.paidSearch'],
  ['Paid social', 'channel.paidSocial'],
  ['Social', 'channel.social'],
  ['Email / messaging', 'channel.email'],
  ['Referral', 'channel.referral'],
  ['Marketplace', 'channel.marketplace'],
  ['Mobile', 'device.mobile'],
  ['Tablet', 'device.tablet'],
  ['Desktop', 'device.desktop'],
  ['New', 'visitorType.new'],
  ['Returning', 'visitorType.returning'],
  ['Unknown', 'unknown'],
  ['Other', 'other'],
  ['Meta ads', 'metaAds'],
  ['Not linked to a visit', 'notLinked'],
])
export function serverLabel(t: T, value: string) {
  const key = SERVER_LABELS.get(value)
  return key ? t(`showcase.analytics.${key}`) : value
}

/** Date and time on the store's clock (`zone`), as the admin tables show it. */
export const whenText = (iso: string, locale: string, zone: string) => formatDate(iso, locale, { dateStyle: 'medium', timeStyle: 'short' }, zone) || '-'

/** "1m 05s", "42s". */
export function duration(t: T, ms: number | null) {
  if (ms == null || !Number.isFinite(ms)) return '-'
  const s = Math.round(ms / 1000)
  return s < 60
    ? t('showcase.analytics.duration.seconds', { seconds: s })
    : t('showcase.analytics.duration.minutes', { minutes: Math.floor(s / 60), seconds: String(s % 60).padStart(2, '0') })
}

const regionNames = new Map<string, Intl.DisplayNames | null>()
/** "IN" -> "India"; anything else as it is. */
export function countryName(t: T, locale: string, code: string | null | undefined) {
  if (!code || !/^[A-Z]{2}$/.test(code)) return code ? serverLabel(t, code) : '-'
  let names = regionNames.get(locale)
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      names = null
    }
    regionNames.set(locale, names)
  }
  return names?.of(code) ?? code
}

/** A donut and table of visits by one trait, with each value's contact rate. */
export function ShareCard({ title, rows, colors, label }: { title: string; rows: ShowcaseShareRow[]; colors?: Record<string, string>; label?: (key: string) => string }) {
  const t = useTranslations('controller.ecom')
  const total = rows.reduce((s, r) => s + r.sessions, 0)
  const name = label ?? ((k: string) => k)
  const cols: Col<ShowcaseShareRow>[] = [
    { key: 'key', label: title, render: r => name(r.key), sort: r => name(r.key) },
    { key: 'sessions', label: t('showcase.analytics.cols.visits'), num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'share', label: t('showcase.analytics.cols.share'), num: true, sort: r => r.sessions, render: r => rateText(r.sessions, total, 0) },
    { key: 'conv', label: t('showcase.analytics.cols.contactRate'), num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 1) },
  ]
  return (
    <Section title={title}>
      {total === 0 ? (
        <Empty msg={t('showcase.analytics.noDetail')} />
      ) : (
        <div className="space-y-4">
          <GrowDonut size={110} segments={rows.slice(0, 8).map((r, i) => ({ label: name(r.key), value: r.sessions, color: colors?.[r.key] ?? PALETTE[i % PALETTE.length] }))} />
          <Table rows={rows} cols={cols} rowKey={r => r.key} pageSize={10} />
        </div>
      )}
    </Section>
  )
}
