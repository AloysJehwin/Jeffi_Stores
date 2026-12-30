'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, type StatusMap } from '@/components/admin/kit'

export const API = '/api/controller/marketing/campaigns'
export const HOME = '/marketing/campaigns'

export const useT = () => useTranslations('controller.marketing')
export type T = ReturnType<typeof useT>

// i18n-keys: controller.marketing.campaigns.status.*
// i18n-keys: controller.marketing.campaigns.recipientStatus.*
// i18n-keys: controller.marketing.campaigns.kinds.*
// i18n-keys: controller.marketing.campaigns.channels.*
// i18n-keys: controller.marketing.campaigns.sources.*
// i18n-keys: controller.marketing.campaigns.consent.*

export const campaignStatusMap = (t: T): StatusMap => ({
  draft: { label: t('campaigns.status.draft'), tone: 'muted' },
  scheduled: { label: t('campaigns.status.scheduled'), tone: 'blue' },
  running: { label: t('campaigns.status.running'), tone: 'green' },
  paused: { label: t('campaigns.status.paused'), tone: 'amber' },
  completed: { label: t('campaigns.status.completed'), tone: 'muted' },
  cancelled: { label: t('campaigns.status.cancelled'), tone: 'red' },
})

export const recipientStatusMap = (t: T): StatusMap => ({
  sending: { label: t('campaigns.recipientStatus.sending'), tone: 'blue' },
  sent: { label: t('campaigns.recipientStatus.sent'), tone: 'green' },
  failed: { label: t('campaigns.recipientStatus.failed'), tone: 'red' },
  skipped: { label: t('campaigns.recipientStatus.skipped'), tone: 'muted' },
  suppressed: { label: t('campaigns.recipientStatus.suppressed'), tone: 'amber' },
})

// i18n-keys: controller.marketing.campaigns.recipients.reasons.*
const REASONS = ['opted_out', 'no_consent', 'unsubscribed', 'duplicate', 'in_support', 'coupon_named', 'coupon_region', 'coupon_not_new']
/** Why somebody did not get a message, in words; a provider's own error stays as it came. */
export const reasonText = (t: T, reason: string | null) => (reason && REASONS.includes(reason) ? t(`campaigns.recipients.reasons.${reason}`) : reason ?? '')

export const rate = (n: number, of: number) => (of ? `${((n / of) * 100).toFixed(1)}%` : '-')

/** GET a JSON endpoint into state; reload() fetches again. */
export function useLoad<D>(url: string | null): { data: D | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<D | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!!url)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!url) return
    let alive = true
    setLoading(true)
    api<D>(url).then(r => {
      if (!alive) return
      if (r.ok) {
        setData(r.data)
        setError(null)
      } else setError(r.data?.error || 'Request failed')
      setLoading(false)
    }, () => alive && (setError('Request failed'), setLoading(false)))
    return () => {
      alive = false
    }
  }, [url, n])
  const reload = useCallback(() => setN(x => x + 1), [])
  return { data, error, loading, reload }
}

/** A language by its code, named in the language of the page. */
export function languageName(code: string, page: string): string {
  try {
    return new Intl.DisplayNames([page, 'en'], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Hours of the day as select options, labelled 00:00 … 23:00. */
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))

/** ISO instant ↔ the picker's 'YYYY-MM-DDTHH:mm', read as India time. */
export function isoToIst(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() + 330 * 60_000)
  return d.toISOString().slice(0, 16)
}
export function istToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null
  return new Date(`${local}:00+05:30`).toISOString()
}
