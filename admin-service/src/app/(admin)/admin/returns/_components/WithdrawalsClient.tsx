'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge, EmptyState, ErrorState, FormButton, InfiniteFooter, SegmentedControl, fetchJson, useInfiniteList } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { ap } from '@/lib/shared/admin-path'
import RequestCardsLoading from './RequestCardsLoading'
import Ltr from '@/components/ui/Ltr'

type Status = 'open' | 'handled' | 'all'

interface Withdrawal {
  id: string
  order_id: string | null
  order_number: string | null
  full_name: string
  order_reference: string
  items: string | null
  email: string | null
  received_at: string
  handled_at: string | null
  handled_by_name: string | null
}

const PAGE_SIZE = 50
const STATUSES: Status[] = ['open', 'handled', 'all']

// Declarations of withdrawal from the store's withdrawal page (stores in Europe). What the shopper typed is plain
// text: never HTML, never a link.
export default function WithdrawalsClient() {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const canWrite = useCanWrite('returns:write')
  const toast = useActionToast()
  const [status, setStatus] = useState<Status>('open')
  const [busy, setBusy] = useState<string | null>(null)
  const list = useInfiniteList<Withdrawal>({
    key: status,
    pageSize: PAGE_SIZE,
    getKey: r => r.id,
    fetchPage: async (page, signal) => {
      const data = await fetchJson(`/api/admin/returns/withdrawals?status=${status}&page=${page}`, signal)
      return { rows: data.withdrawals ?? [], total: data.total ?? null, hasMore: data.hasMore }
    },
  })

  const markHandled = async (id: string) => {
    setBusy(id)
    try {
      await fetchJson(`/api/admin/returns/withdrawals/${encodeURIComponent(id)}/handled`, undefined, { method: 'POST' })
      toast.success(t('returns.withdrawals.handledToast'))
      list.reload()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const rows = list.rows
  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-secondary">{t('returns.withdrawals.intro')}</p>
      <SegmentedControl
        options={STATUSES.map(value => ({ value, label: t(`returns.withdrawals.status.${value}`) }))}
        value={status}
        onChange={setStatus}
        ariaLabel={t('returns.withdrawals.show')}
      />
      {list.loading ? (
        <RequestCardsLoading />
      ) : list.error && !rows.length ? (
        <ErrorState body={list.error} />
      ) : !rows.length ? (
        <EmptyState title={t(`returns.withdrawals.empty.${status}`)} body={t('returns.withdrawals.emptyBody')} />
      ) : (
        <>
          <ul className="space-y-3">
            {rows.map(w => (
              <li key={w.id} className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default bg-surface-secondary px-4 py-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{w.full_name}</span>
                    <Badge tone={w.handled_at ? 'green' : 'amber'}>{t(`returns.withdrawals.status.${w.handled_at ? 'handled' : 'open'}`)}</Badge>
                  </div>
                  <span className="text-xs text-foreground-secondary">{t('returns.withdrawals.received', { when: f.dateTime(w.received_at) })}</span>
                </div>
                <dl className="grid gap-x-6 gap-y-2 px-4 py-3 text-sm sm:grid-cols-[max-content_1fr]">
                  <dt className="text-foreground-secondary">{t('returns.withdrawals.order')}</dt>
                  <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">
                    {w.order_id && w.order_number ? (
                      <Link href={ap(`/admin/orders/${w.order_id}/view`)} className="font-medium text-accent-500 underline hover:text-accent-600">
                        #{w.order_number}
                      </Link>
                    ) : (
                      <>
                        {w.order_reference} <span className="text-foreground-muted">· {t('returns.withdrawals.noMatch')}</span>
                      </>
                    )}
                  </dd>
                  <dt className="text-foreground-secondary">{t('returns.withdrawals.items')}</dt>
                  <dd className="min-w-0 whitespace-pre-line text-foreground [overflow-wrap:anywhere]">{w.items ?? t('returns.withdrawals.wholeOrder')}</dd>
                  {w.email && (
                    <>
                      <dt className="text-foreground-secondary">{t('returns.withdrawals.email')}</dt>
                      <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]"><Ltr>{w.email}</Ltr></dd>
                    </>
                  )}
                </dl>
                {(w.handled_at || canWrite) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-default px-4 py-3">
                    <span className="text-xs text-foreground-secondary">
                      {w.handled_at &&
                        (w.handled_by_name
                          ? t('returns.withdrawals.handledBy', { name: w.handled_by_name, when: f.dateTime(w.handled_at) })
                          : t('returns.withdrawals.handledOn', { when: f.dateTime(w.handled_at) }))}
                    </span>
                    {!w.handled_at && (
                      <FormButton type="button" variant="secondary" pending={busy === w.id} onClick={() => markHandled(w.id)}>
                        {t('returns.withdrawals.markHandled')}
                      </FormButton>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <InfiniteFooter shown={rows.length} control={list} noun={t('returns.withdrawals.noun')} />
        </>
      )}
    </div>
  )
}
