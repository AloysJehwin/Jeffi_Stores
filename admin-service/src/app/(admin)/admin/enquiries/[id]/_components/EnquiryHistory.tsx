'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Card, ORDER_STATUS, StatusBadge } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'
import { useAp } from '@/contexts/AdminHostContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import { ENQUIRIES_PATH, sourceName } from '@/lib/enquiries/sources'
import { enquiryStatus } from '../../_status'

function Row({ href, title, note, end }: { href: string; title: ReactNode; note: ReactNode; end: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex min-h-control items-center justify-between gap-3 px-4 py-2 hover:bg-surface-secondary md:px-5">
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground">{title}</span>
          <span className="block truncate text-xs text-foreground-muted">{note}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-sm tabular-nums text-foreground">{end}</span>
      </Link>
    </li>
  )
}

const text = (v: unknown) => (v === null || v === undefined || v === '' ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v))

/** What else the store knows of this buyer, and the enquiry as the site sent it. */
export default function EnquiryHistory({ e }: { e: EnquiryDetail }) {
  const t = useTranslations('admin.customers')
  const ap = useAp()
  const sf = useStoreFormatters()
  const statuses = enquiryStatus(t)
  const sent = Object.entries(e.raw ?? {})

  return (
    <>
      {e.orders && e.orders.length > 0 && (
        <Card flush title={t('enquiries.detail.orders')} hint={t('enquiries.detail.ordersCount', { count: e.customer?.orders ?? e.orders.length })}>
          <ul className="divide-y divide-border-default border-t border-border-default">
            {e.orders.map(o => (
              <Row
                key={o.id}
                href={ap(`/admin/orders/${o.id}/view`)}
                title={<Ltr>{o.order_number}</Ltr>}
                note={sf.date(o.created_at)}
                end={
                  <>
                    <StatusBadge status={o.status} map={ORDER_STATUS} />
                    {sf.money(o.total)}
                  </>
                }
              />
            ))}
          </ul>
        </Card>
      )}

      {e.others.length > 0 && (
        <Card flush title={t('enquiries.detail.others')}>
          <ul className="divide-y divide-border-default border-t border-border-default">
            {e.others.map(o => (
              <Row
                key={o.id}
                href={ap(`${ENQUIRIES_PATH}/${o.id}/view`)}
                title={o.product_name || o.category_name || t('enquiries.noProduct')}
                note={`${sourceName(o.source)} · ${sf.dateTime(o.received_at)}`}
                end={<StatusBadge status={o.status} map={statuses} />}
              />
            ))}
          </ul>
        </Card>
      )}

      {sent.length > 0 && (
        <details className="rounded-xl border border-border-default bg-surface-elevated" data-card="">
          <summary className="flex min-h-control cursor-pointer items-center px-4 py-2 text-sm font-medium text-foreground md:px-5">{t('enquiries.detail.raw', { source: sourceName(e.source) })}</summary>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-border-default px-4 py-4 sm:grid-cols-2 md:px-5">
            {sent.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="font-mono text-[11px] text-foreground-muted">{k}</dt>
                <dd className="whitespace-pre-line text-sm text-foreground [overflow-wrap:anywhere]">
                  <bdi>{text(v)}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  )
}
