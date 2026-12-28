'use client'

import { useTranslations } from 'next-intl'
import { DraftLockBadge, QUOTATION_STATUS, StatusBadge, badgeCls, type InfiniteList } from '@/components/admin/kit'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import type { PagerControl } from '@/components/admin/kit/pager'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import HoverCard from '@/components/ui/HoverCard'
import Ltr from '@/components/ui/Ltr'
import { ap } from '@/lib/shared/admin-path'
import type { Quotation } from '../QuotationsClient'
import QuotationsMobileList from './QuotationsMobileList'

// The list and Drafts tabs' table, ordered by the API (?sort&dir): the list scrolls on, Drafts pages with arrows.
// Both tabs keep the person's columns of the quotations list.

interface Props {
  section: 'list' | 'drafts'
  /** The list tab's rows. */
  list: InfiniteList<Quotation>
  /** The Drafts tab's page. */
  drafts: { rows: Quotation[]; loading: boolean; pager: PagerControl }
  canWrite: boolean
  /** Money and a date as the page writes them. */
  cur: (v: number | string) => string
  date: (d: string) => string
  sendingEmailId: string | null
  onOpen: (q: Quotation) => void
  onEdit: (id: string) => void
  onSendEmail: (id: string) => void
  onConvert: (q: Quotation) => void
  onDelete: (id: string) => void
}

export default function QuotationsTable({ section, list, drafts, canWrite, cur, date, sendingEmailId, onOpen, onEdit, onSendEmail, onConvert, onDelete }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const viewHref = (q: Quotation) => ap(`/admin/quotations/${q.id}/view`)

  const cols: DataCol<Quotation>[] = [
    {
      key: 'quote_number',
      label: t('quotations.cols.quoteNo'),
      sortParam: 'quote_number',
      ownClick: true,
      className: 'font-mono font-semibold',
      render: q => (
        <HoverCard
          trigger={
            <a href={viewHref(q)} className="text-accent-500 hover:text-accent-600 hover:underline">
              {q.quote_number}
            </a>
          }
          align="left"
          side="bottom"
          width="260px"
        >
          <div className="space-y-2 p-3">
            <p className="font-mono text-sm font-semibold text-foreground"><Ltr>{q.quote_number}</Ltr></p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-sans text-xs font-normal">
              <span className="text-foreground-muted">{t('quotations.cols.customer')}</span>
              <span className="truncate font-medium text-foreground" title={q.consignee_name || undefined}>{q.consignee_name || '—'}</span>
              {q.consignee_phone && (
                <>
                  <span className="text-foreground-muted">{t('quotations.cols.phone')}</span>
                  <span className="text-foreground"><Ltr>{q.consignee_phone}</Ltr></span>
                </>
              )}
              {q.consignee_city && (
                <>
                  <span className="text-foreground-muted">{t('quotations.cols.city')}</span>
                  <span className="text-foreground">
                    {q.consignee_city}
                    {q.consignee_state ? `, ${q.consignee_state}` : ''}
                  </span>
                </>
              )}
              <span className="text-foreground-muted">{t('quotations.cols.date')}</span>
              <span className="text-foreground">{date(q.quote_date)}</span>
              <span className="text-foreground-muted">{t('quotations.cols.total')}</span>
              <span className="font-semibold text-foreground">{cur(q.total_amount)}</span>
              <span className="text-foreground-muted">{t('quotations.cols.status')}</span>
              <span>
                <StatusBadge status={q.status} map={QUOTATION_STATUS} />
              </span>
            </div>
          </div>
        </HoverCard>
      ),
    },
    { key: 'quote_date', label: t('quotations.cols.date'), sortParam: 'quote_date', sortType: 'date', className: 'text-foreground-secondary', render: q => date(q.quote_date) },
    { key: 'consignee_name', label: t('quotations.cols.consignee'), sortParam: 'consignee_name', exportKey: 'consignee', wrap: true, className: 'text-foreground', render: q => q.consignee_name || '—' },
    { key: 'total_amount', label: t('quotations.cols.total'), sortParam: 'total_amount', exportKey: 'total', num: true, className: 'font-semibold text-foreground', render: q => cur(q.total_amount) },
    {
      key: 'status',
      label: t('quotations.cols.status'),
      sortParam: 'status',
      render: q => (
        <>
          <StatusBadge status={q.status} map={QUOTATION_STATUS} />
          {q.lock && <span className="ms-1.5"><DraftLockBadge lock={q.lock} mine={q.lock.mine} /></span>}
        </>
      ),
    },
  ]

  const actions = (q: Quotation): RowAction[] => [
    { key: 'edit', kind: 'edit', label: tc('actions.edit'), hidden: q.status !== 'draft' || !!q.from_rfq || !canWrite, onSelect: () => onEdit(q.id) },
    { key: 'view', kind: 'open', label: t('quotations.list.viewDetail'), href: viewHref(q) },
    { key: 'download', kind: 'download', label: t('quotations.downloadPdf'), href: `/api/admin/quotations/${q.id}/pdf`, target: '_blank' },
    {
      key: 'email',
      kind: 'email',
      label: t('quotations.list.sendEmailTo', { email: String(q.consignee_email) }),
      hidden: q.status !== 'final' || !q.consignee_email,
      busy: sendingEmailId === q.id,
      onSelect: () => onSendEmail(q.id),
    },
  ]

  // After the row's actions: the conversion (or its invoice), then delete on its own.
  const aside = (q: Quotation) => (
    <>
      {q.status === 'final' && !q.converted_order_id && canWrite && (
        <button onClick={() => onConvert(q)} title={t('quotations.convert.title')} className="control-sm whitespace-nowrap bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50">
          {t('quotations.list.toInvoice')}
        </button>
      )}
      {q.status === 'final' && q.converted_order_id && (
        <a href={ap(`/admin/invoices/${q.converted_order_id}/view`)} className={`${badgeCls('blue')} hover:opacity-80`}>
          {t('quotations.list.invoicedLink')}
        </a>
      )}
      <RowActions
        size="sm"
        actions={[
          {
            key: 'delete',
            kind: 'delete',
            label: tc('actions.delete'),
            hidden: q.status !== 'draft' || !canWrite,
            onSelect: () => onDelete(q.id),
            confirm: { title: t('quotations.list.deleteTitle'), message: t('quotations.list.deleteMessage'), confirmLabel: tc('actions.delete'), variant: 'danger' },
          },
        ]}
      />
    </>
  )

  const isDrafts = section === 'drafts'
  return (
    <DataTable
      rows={isDrafts ? drafts.rows : list.rows}
      cols={cols}
      rowKey={q => q.id}
      {...(isDrafts ? { pager: drafts.pager, loading: drafts.loading } : { infinite: list })}
      onRowClick={onOpen}
      rowActions={actions}
      rowAside={aside}
      mobile={rows => <QuotationsMobileList quotations={rows} canWrite={canWrite} sendingEmailId={sendingEmailId} onSendEmail={onSendEmail} onDelete={onDelete} onConvert={onConvert} />}
      ownColumns={{ list: 'quotations' }}
      cardHead={{ title: 'quote_number', status: 'status', amount: 'total_amount' }}
      tour="quotations.table"
      loadingHeads
      empty={isDrafts ? t('quotations.list.noDrafts') : { title: t('quotations.list.emptyTitle'), body: t('quotations.list.emptyBody') }}
      noun={isDrafts ? t('quotations.draftsNoun') : t('quotations.nounLower')}
    />
  )
}
