'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { DataTable, StatusBadge, type DataCol, type EmptyStateProps, type LoadPage } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import Ltr from '@/components/ui/Ltr'
import { useAp } from '@/contexts/AdminHostContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { EnquiryRow } from '@/lib/enquiries/list'
import { ENQUIRY_SOURCES_PATH, sourceName } from '@/lib/enquiries/sources'
import { enquiryKind, enquiryStatus } from '../_status'
import EnquiriesMobileList from './EnquiriesMobileList'

export interface EnquiryListRow extends EnquiryRow {
  href: string
}

interface Props {
  rows: EnquiryListRow[]
  total: number
  page: number
  pageSize: number
  loadPage?: LoadPage<EnquiryListRow>
  filtered: boolean
  /** A site is connected, or was. */
  connected: boolean
}

const dash = '-'

export default function EnquiriesTable({ rows, total, page, pageSize, loadPage, filtered, connected }: Props) {
  const t = useTranslations('admin.customers')
  const ap = useAp()
  const sf = useStoreFormatters()
  const statuses = enquiryStatus(t)
  const kinds = enquiryKind(t)

  const cols: DataCol<EnquiryListRow>[] = [
    {
      key: 'received',
      label: t('enquiries.col.received'),
      sortParam: 'received',
      sortType: 'date',
      render: r => <span className="text-xs text-foreground-secondary">{sf.dateTime(r.received_at)}</span>,
    },
    {
      key: 'buyer',
      label: t('enquiries.col.buyer'),
      sortParam: 'buyer',
      render: r => {
        const place = [r.buyer_city, r.buyer_state].filter(Boolean).join(', ')
        const who = r.buyer_name || r.buyer_company
        return (
          <div className="min-w-0 max-w-[220px]">
            <Link href={r.href} className="block truncate font-medium text-foreground hover:text-accent-500 hover:underline" title={who || undefined}>
              {who || (r.buyer_phone ? <Ltr>{r.buyer_phone}</Ltr> : t('enquiries.unknownBuyer'))}
            </Link>
            <p className="truncate text-xs text-foreground-muted">{[r.buyer_name ? r.buyer_company : null, place].filter(Boolean).join(' · ') || dash}</p>
          </div>
        )
      },
    },
    {
      key: 'product',
      label: t('enquiries.col.product'),
      sortParam: 'product',
      render: r => (
        <div className="min-w-0 max-w-[280px]">
          <p className="truncate text-foreground" title={r.product || undefined}>{r.product || t('enquiries.noProduct')}</p>
          {r.quantity && <p className="truncate text-xs text-foreground-muted">{t('enquiries.quantity', { quantity: r.quantity })}</p>}
        </div>
      ),
    },
    {
      key: 'source',
      label: t('enquiries.col.source'),
      sortParam: 'source',
      hideBelow: 'lg',
      render: r => (
        <div className="min-w-0">
          <p className="text-foreground-secondary">{sourceName(r.source)}</p>
          <p className="text-xs text-foreground-muted">{kinds[r.kind]}</p>
        </div>
      ),
    },
    {
      key: 'status',
      label: t('enquiries.col.status'),
      sortParam: 'status',
      render: r => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <StatusBadge status={r.status} map={statuses} />
          {r.waiting && <span className={badgeCls('red')} title={t('enquiries.waitingHint')}>{t('enquiries.waiting')}</span>}
        </span>
      ),
    },
    { key: 'assigned', label: t('enquiries.col.assigned'), sortParam: 'assigned', hideBelow: 'xl', render: r => <span className="block max-w-[160px] truncate text-foreground-secondary">{r.assigned || dash}</span> },
  ]

  const empty: EmptyStateProps = filtered
    ? { title: t('enquiries.empty.noMatch') }
    : connected
      ? { title: t('enquiries.empty.none'), body: t('enquiries.empty.noneBody') }
      : { title: t('enquiries.empty.notConnected'), body: t('enquiries.empty.notConnectedBody'), action: { label: t('enquiries.empty.connect'), href: ap(ENQUIRY_SOURCES_PATH) } }

  return (
    <DataTable<EnquiryListRow>
      mode="server"
      loadPage={loadPage}
      rows={rows}
      cols={cols}
      rowKey={r => r.id}
      exportKey="enquiries"
      ownColumns={{ list: 'enquiries' }}
      cardHead={{ title: 'product', status: 'status' }}
      total={total}
      page={page}
      pageSize={pageSize}
      mobile={list => <EnquiriesMobileList rows={list} />}
      empty={empty}
      rowActions={r => [{ key: 'view', kind: 'view', label: t('enquiries.view'), href: r.href }]}
    />
  )
}
