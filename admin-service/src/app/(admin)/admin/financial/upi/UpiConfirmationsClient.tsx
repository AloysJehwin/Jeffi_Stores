'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import MobileCard from '@/components/admin/MobileCard'
import { ActionButton, CopyValue, DataTable, Section, StatusBadge, fetchJson, useActionToast, usePagedList, type DataCol, type StatusMap } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import Ltr from '@/components/ui/Ltr'

// Manual-UPI intents (GET /api/admin/payments/upi). Field names are read loosely: the list may carry
// the raw intent (refs / result) or already-joined order and customer columns.
interface Row {
  id: string
  status: string
  purpose?: string
  amount_paise?: number | string
  amountPaise?: number
  utr?: string | null
  payer_vpa?: string | null
  created_at?: string
  confirmed_at?: string | null
  order_id?: string | null
  order_number?: string | null
  orderId?: string | null
  orderNumber?: string | null
  customer_name?: string | null
  customer_email?: string | null
  customer_phone?: string | null
  customerName?: string | null
  customer?: { name?: string | null; email?: string | null; phone?: string | null } | null
  refs?: { orderId?: string | null } | null
  result?: { orderId?: string | null; orderNumber?: string | null } | null
  /** Bank emails that match this payment but could not be verified as coming from a bank (never auto-confirm). */
  suggestions?: Suggestion[] | null
  suggestion?: Suggestion | null
}

interface Suggestion {
  id?: string
  utr?: string | null
  amount_paise?: number | string | null
  amountPaise?: number | null
  sender_vpa?: string | null
  senderVpa?: string | null
  bank_domain?: string | null
  bankDomain?: string | null
  observed_at?: string | null
  observedAt?: string | null
}

const PAGE_SIZE = 10

const inr = (r: Row) => `₹${((Number(r.amount_paise ?? r.amountPaise) || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const orderId = (r: Row) => r.order_id ?? r.orderId ?? r.result?.orderId ?? r.refs?.orderId ?? null
const orderNo = (r: Row) => r.order_number ?? r.orderNumber ?? r.result?.orderNumber ?? null
const customer = (r: Row) => r.customer_name ?? r.customerName ?? r.customer?.name ?? null
const contact = (r: Row) => r.customer_email ?? r.customer?.email ?? r.customer_phone ?? r.customer?.phone ?? r.payer_vpa ?? null
const suggestionsOf = (r: Row): Suggestion[] => (r.suggestions?.length ? r.suggestions : r.suggestion ? [r.suggestion] : [])
export default function UpiConfirmationsClient() {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const formatters = createFormatters(useLocale())
  const when = (iso?: string | null) =>
    iso ? formatters.date(iso, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || '-' : '-'
  const statusMap: StatusMap = {
    awaiting_confirmation: { label: t('financial.upi.status.awaiting'), tone: 'amber' },
    completed: { label: t('financial.upi.status.approved'), tone: 'green' },
    rejected: { label: t('financial.upi.status.rejected'), tone: 'red' },
    pending: { label: tc('status.pending'), tone: 'muted' },
    failed: { label: tc('status.failed'), tone: 'red' },
    expired: { label: t('financial.upi.status.expired'), tone: 'muted' },
    cancelled: { label: tc('status.cancelled'), tone: 'muted' },
  }
  const filters = [
    { value: 'awaiting_confirmation', label: t('financial.upi.status.awaiting') },
    { value: 'completed', label: t('financial.upi.status.approved') },
    { value: 'rejected', label: t('financial.upi.status.rejected') },
  ]
  const [status, setStatus] = useState('awaiting_confirmation')
  const toast = useActionToast()
  const list = usePagedList<Row>({
    key: status,
    pageSize: PAGE_SIZE,
    fetchPage: async (page, signal) => {
      const q = new URLSearchParams({ status, page: String(page), limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) })
      const data = await fetchJson(`/api/admin/payments/upi?${q}`, signal)
      const all: Row[] = data.items ?? data.intents ?? data.rows ?? []
      // An API that ignores paging returns everything; slice so the Pager still works.
      const rows = all.length > PAGE_SIZE ? all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : all
      return { rows, total: data.total ?? (all.length > PAGE_SIZE ? all.length : null) }
    },
  })

  async function decide(r: Row, action: 'approve' | 'reject') {
    try {
      await fetchJson(`/api/admin/payments/upi/${encodeURIComponent(r.id)}/decide`, undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      toast.success(action === 'approve' ? t('financial.upi.approved', { amount: inr(r) }) : t('financial.upi.rejected', { amount: inr(r) }))
      list.reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('financial.upi.updateFailed'))
    }
  }

  const cols: DataCol<Row>[] = [
    {
      key: 'order',
      label: t('financial.col.order'),
      render: r => {
        const id = orderId(r)
        const label = orderNo(r) ? `#${orderNo(r)}` : r.purpose != null ? r.purpose.replace(/_/g, ' ') : t('financial.upi.paymentFallback')
        return id ? (
          <Link href={ap(`/admin/orders/${id}`)} className="font-medium text-accent-500 hover:underline">
            {label}
          </Link>
        ) : (
          <span className="text-foreground-secondary">{label}</span>
        )
      },
    },
    {
      key: 'customer',
      label: t('financial.col.customer'),
      render: r => (
        <span className="text-foreground">
          {customer(r) ?? '-'}
          {contact(r) && <span className="block text-xs text-foreground-muted md:max-w-[240px] md:truncate" title={contact(r) || undefined}>{contact(r)}</span>}
        </span>
      ),
    },
    { key: 'amount', label: t('financial.col.amount'), num: true, render: r => <span className="font-semibold tabular-nums text-foreground">{inr(r)}</span> },
    {
      key: 'utr',
      label: t('financial.col.utr'),
      render: r =>
        r.utr ? (
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-foreground">
            {r.utr}
            <CopyValue value={r.utr} label={t('financial.upi.copyUtr')} />
          </span>
        ) : (
          <span className="text-foreground-muted">-</span>
        ),
    },
    {
      key: 'suggestion',
      label: t('financial.upi.unverifiedEmail'),
      hideBelow: 'lg',
      render: r => {
        const list = suggestionsOf(r)
        if (!list.length) return <span className="text-foreground-muted">-</span>
        return (
          <span className="block space-y-1 whitespace-normal text-xs text-foreground-secondary [overflow-wrap:anywhere] md:min-w-[14rem] md:max-w-[22rem]">
            {list.slice(0, 3).map((s, i) => {
              const paise = Number(s.amount_paise ?? s.amountPaise)
              const utr = s.utr ?? null
              return (
                <span key={s.id ?? i} className="block">
                  {Number.isFinite(paise) && paise > 0 ? `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : t('financial.upi.credit')}
                  {utr ? (
                    <>
                      {' · UTR '}
                      <span className={`font-mono ${r.utr && utr === r.utr ? 'text-green-600 dark:text-green-400' : 'text-foreground'}`}><Ltr>{utr}</Ltr></span>
                    </>
                  ) : null}
                  <span className="block text-foreground-muted">
                    {[s.sender_vpa ?? s.senderVpa, s.bank_domain ?? s.bankDomain, when(s.observed_at ?? s.observedAt)].filter(v => v && v !== '-').join(' · ')}
                  </span>
                </span>
              )
            })}
            <span className="block text-[11px] text-foreground-muted">{t('financial.upi.senderNotVerified')}</span>
          </span>
        )
      },
    },
    { key: 'when', label: t('financial.upi.when'), hideBelow: 'md', render: r => <span className="whitespace-nowrap text-foreground-secondary">{when(r.confirmed_at ?? r.created_at)}</span> },
    { key: 'status', label: t('financial.col.status'), hideBelow: 'lg', render: r => <StatusBadge status={r.status} map={statusMap} /> },
    {
      key: 'actions',
      label: '',
      render: r =>
        r.status === 'awaiting_confirmation' ? (
          <span className="flex flex-wrap justify-end gap-2">
            <ActionButton
              variant="primary"
              action={{
                label: t('financial.upi.approve'),
                icon: Check,
                scope: 'orders:write',
                confirm: { title: t('financial.upi.approveTitle'), message: t('financial.upi.approveMessage', { amount: inr(r), utr: r.utr ?? '-' }), confirmLabel: t('financial.upi.approve') },
                onClick: () => decide(r, 'approve'),
              }}
            />
            <ActionButton
              action={{
                label: t('financial.upi.reject'),
                icon: X,
                danger: true,
                scope: 'orders:write',
                confirm: { title: t('financial.upi.rejectTitle'), message: t('financial.upi.rejectMessage', { utr: r.utr ?? '-', amount: inr(r) }), confirmLabel: t('financial.upi.reject'), variant: 'danger' },
                onClick: () => decide(r, 'reject'),
              }}
            />
          </span>
        ) : null,
    },
  ]

  // Phones get a card per payment, built from the same cells so Approve / Reject keep their confirmations.
  const cell = (key: string, r: Row) => cols.find(c => c.key === key)!.render(r)
  const card = (r: Row) => (
    <MobileCard>
      <div className="space-y-2 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 break-words">
            {cell('order', r)}
            <div className="text-xs">{cell('when', r)}</div>
          </div>
          <span className="shrink-0 whitespace-nowrap">{cell('amount', r)}</span>
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">{cell('customer', r)}</div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span className="text-xs text-foreground-muted">UTR</span>
            {cell('utr', r)}
          </span>
          {cell('status', r)}
        </div>
        {suggestionsOf(r).length > 0 && (
          <div className="rounded-lg bg-surface-secondary p-2 [overflow-wrap:anywhere]">
            <p className="mb-1 text-xs font-medium text-foreground-muted">{t('financial.upi.unverifiedEmail')}</p>
            {cell('suggestion', r)}
          </div>
        )}
        {r.status === 'awaiting_confirmation' && <div className="pt-1 [&_button]:h-control [&_button]:flex-1">{cell('actions', r)}</div>}
      </div>
    </MobileCard>
  )

  return (
    <Section title={t('financial.col.payments')}>
      <div data-tour="upi.filter" className="mb-4 w-full max-w-[14rem]">
        <AdminSelect sm value={status} onChange={setStatus} options={filters} />
      </div>
      <div data-tour="upi.table">
      <DataTable<Row>
        bare
        rows={list.rows}
        mobileCard={card}
        cols={list.rows.some(r => suggestionsOf(r).length) ? cols : cols.filter(c => c.key !== 'suggestion')}
        rowKey={r => r.id}
        pager={list.pager}
        loading={list.loading}
        error={list.error}
        noun={t('financial.nouns.payments')}
        empty={status === 'awaiting_confirmation' ? t('financial.upi.noneWaiting') : t('financial.upi.noneMatching')}
      />
      </div>
    </Section>
  )
}
