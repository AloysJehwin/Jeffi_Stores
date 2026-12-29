'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { CardDetail } from '@/components/admin/kit/card-details'
import { ap } from '@/lib/shared/admin-path'
import Ltr from '@/components/ui/Ltr'

// The details grid of a return or replacement card, under the list's column menu.

export interface RequestDetailRow {
  reason: string
  customer_name?: string | null
  first_name?: string | null
  last_name?: string | null
  user_email?: string | null
  customer_email?: string | null
  rvp_awb_number?: string | null
  rvp_created_at?: string | null
  return_tracking_number?: string | null
  received_at?: string | null
  replacement_order_id?: string | null
  replacement_order_number?: string | null
}

const DMY = { day: 'numeric', month: 'numeric', year: 'numeric' } as const

export function customerName(row: RequestDetailRow, unknown: string) {
  const full = `${row.first_name || ''} ${row.last_name || ''}`.trim()
  return full || row.customer_name || unknown
}

/** A card's details in their standard order; `reasons` words a reason, a replacement adds its order. */
export function useRequestDetails<T extends RequestDetailRow>(reasons: Record<string, string>, replacement = false): CardDetail<T>[] {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  return useMemo(() => {
    const details: CardDetail<T>[] = [
      {
        key: 'customer',
        label: t('returns.cols.customer'),
        render: r => (
          <>
            <p className="font-medium text-foreground">{customerName(r, t('returns.card.unknown'))}</p>
            <p className="text-foreground-muted text-xs break-words">{r.user_email || r.customer_email || ''}</p>
          </>
        ),
      },
      {
        key: 'reason',
        label: t('returns.cols.reason'),
        // i18n-keys: admin.commerce.returns.reason.*
        render: r => <p className="font-medium text-foreground">{reasons[r.reason] ? t(`returns.reason.${reasons[r.reason]}`) : r.reason}</p>,
      },
      {
        key: 'pickup_awb',
        label: 'RVP AWB', // i18n-ignore
        render: r =>
          r.rvp_awb_number ? (
            <>
              <p className="font-mono text-sm text-foreground break-all"><Ltr>{r.rvp_awb_number}</Ltr></p>
              {r.rvp_created_at && <p className="text-xs text-foreground-muted">{f.date(r.rvp_created_at, DMY)}</p>}
            </>
          ) : null,
      },
      {
        key: 'tracking',
        label: t('returns.card.returnTracking'),
        render: r => (r.return_tracking_number ? <p className="font-mono text-sm text-foreground break-words"><Ltr>{r.return_tracking_number}</Ltr></p> : null),
      },
      {
        key: 'received_at',
        label: t('returns.card.receivedAt'),
        render: r => (r.received_at ? <p className="font-medium text-foreground">{f.date(r.received_at, DMY)}</p> : null),
      },
    ]
    if (replacement)
      details.push({
        key: 'replacement_order',
        label: t('replacements.card.order'),
        render: r =>
          r.replacement_order_id && r.replacement_order_number ? (
            <Link href={ap(`/admin/orders/${r.replacement_order_id}/view`)} className="text-sm font-medium text-accent-500 hover:text-accent-600 underline">
              #{r.replacement_order_number}
            </Link>
          ) : null,
      })
    return details
  }, [t, f, reasons, replacement])
}

/** The grid of a card's details as the person shows them; an extra column's value as text. */
export function RequestDetails<T>({ row, details }: { row: T; details: CardDetail<T>[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm [&>*]:min-w-0">
      {details.map(d => {
        const v = d.render(row)
        if (v === null || v === undefined || v === false) return null
        return (
          <div key={d.key} data-card-detail={d.key}>
            <p className="text-foreground-secondary text-xs mb-0.5">{d.label}</p>
            {typeof v === 'string' ? <p className="font-medium text-foreground break-words">{v}</p> : v}
          </div>
        )
      })}
    </div>
  )
}
