'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit'

const TONE = { amazon: 'blue', brand_sheet: 'green', scan: 'green', manual: 'muted', unknown: 'amber' } as const

/** Where a barcode came from. */
export default function SourceBadge({ source }: { source: string | null }) {
  const t = useTranslations('admin.commerce')
  const k = (source ?? 'unknown') as keyof typeof TONE
  // i18n-keys: admin.commerce.barcodes.source.*
  return <Badge tone={TONE[k] ?? 'muted'}>{t(`barcodes.source.${TONE[k] ? k : 'unknown'}`)}</Badge>
}
