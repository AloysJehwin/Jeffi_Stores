'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { when as kitWhen } from '@/components/admin/channels/ui'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import type { AttentionItem } from '@/components/admin/overview/kit'
import { CHANNEL_GROUPS } from '@/lib/traffic/channels'
import { ap } from '@/lib/shared/admin-path'
import type { Attention } from '@/lib/traffic/types'

export { Change, Note, PointChange, bucketLabel, useBucketLabel, rateText, ratio } from '@/components/admin/traffic/shared'

/** Amounts, counts and times on the traffic screens: India's helpers as they were; abroad the store's currency, digit
 *  grouping and time zone. */
export function useTrafficFormats() {
  const india = useStoreIsIndia()
  const { money, count } = useStoreKpiFormats()
  const timeZone = useStoreConfig().region?.timeZone
  return useMemo(() => ({ india, money, count, when: (v: string | null | undefined) => kitWhen(v, timeZone || undefined) }), [india, money, count, timeZone])
}

export const toAttention = (items: Attention[]): AttentionItem[] => items.map(i => ({ ...i, href: i.href ? ap(i.href) : undefined }))

/** A report channel's name, by group id or by the English name the report sends. */
export function useChannelLabel() {
  const t = useTranslations('admin.marketing')
  return (label: string, id: string | undefined = CHANNEL_GROUPS.find(c => c.label === label)?.id) =>
    // i18n-keys: admin.marketing.traffic.channels.*
    id && t.has(`traffic.channels.${id}`) ? t(`traffic.channels.${id}`) : label
}

// Row names the report computes; browser, OS and place names stay as sent.
const VALUE_KEYS: Record<string, string> = {
  Mobile: 'mobile', Tablet: 'tablet', Desktop: 'desktop', Bot: 'bot',
  New: 'new', Returning: 'returning', 'Signed in': 'signedIn', Guest: 'guest',
}

export function useValueLabel() {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.traffic.values.*
  return (value: string) => (VALUE_KEYS[value] ? t(`traffic.values.${VALUE_KEYS[value]}`) : value)
}
