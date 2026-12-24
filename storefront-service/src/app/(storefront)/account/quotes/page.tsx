'use client'

import { useAuth } from '@/contexts/AuthContext'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import { useInfiniteList, fetchJson, InfiniteFooter } from '@/components/admin/kit/infinite'
import { AccountQuotesSkeleton, QuoteRowsSkeleton } from '@/components/visitor/skeletons/account'

interface RFQ {
  id: string
  rfq_number: string
  status: string
  notes: string | null
  item_count: number
  converted_quotation_id: string | null
  created_at: string
}

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
  reviewed: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  converted: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  rejected: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
}

export default function MyQuotesPage() {
  const { user, isLoading } = useAuth()
  const router = useLocaleRouter()
  const t = useTranslations('account')
  const f = useStoreFormatters()
  // i18n-keys: account.quotes.status.*
  const statusLabel = (s: string) => {
    const key = `quotes.status.${s.replace(/_([a-z])/g, (_, c) => c.toUpperCase())}`
    return t.has(key) ? t(key) : s.replace(/_/g, ' ')
  }
  const PAGE_SIZE = 20
  const list = useInfiniteList<RFQ>({
    key: user?.isBusiness ? 'rfqs' : null,
    pageSize: PAGE_SIZE,
    getKey: r => r.id,
    fetchPage: async (p, signal) => {
      const d = await fetchJson<{ rfqs: RFQ[]; total: number }>(`/api/business/rfqs?page=${p}`, signal)
      return { rows: d.rfqs || [], total: d.total ?? null }
    },
  })
  const rfqs = list.rows
  const loading = list.loading
  const initialLoading = list.loading && rfqs.length === 0

  useEffect(() => {
    if (!isLoading && (!user || !user.isBusiness || user.approvalStatus !== 'approved')) {
      router.push('/account')
    }
  }, [user, isLoading])

  if (isLoading || initialLoading) return <AccountQuotesSkeleton />

  return (
    <div className="bg-surface min-h-screen lg:py-8">
      <AccountMobileHeader />
      <div className="container mx-auto px-4 pt-4 lg:pt-0 pb-8">
        <div className="grid grid-cols-1 gap-6">
          <div>
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default">
              <div className="px-4 sm:px-6 py-4 border-b border-border-default">
                <p className="text-sm text-foreground-secondary">
                  {t('quotes.intro')}
                </p>
              </div>

              {rfqs.length === 0 && !loading ? (
                <div className="p-6 sm:p-12 text-center">
                  <svg
                    className="w-16 h-16 mx-auto text-foreground-muted mb-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1}
                      d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"
                    />
                  </svg>
                  <p className="text-foreground-secondary font-medium">{t('quotes.emptyTitle')}</p>
                  <p className="text-sm text-foreground-muted mt-1">
                    {t('quotes.emptyBody')}
                  </p>
                  <LocaleLink
                    href="/products"
                    className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-accent-600 dark:text-accent-400 hover:text-accent-700"
                  >
                    {t('quotes.browse')}
                  </LocaleLink>
                </div>
              ) : loading ? (
                <QuoteRowsSkeleton />
              ) : (
                <div className="divide-y divide-border-default">
                  {rfqs.map(rfq => (
                    <div key={rfq.id} className="p-4 sm:p-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-semibold text-foreground font-mono text-sm [overflow-wrap:anywhere]">{rfq.rfq_number}</span>
                          <span
                            className={`ui-badge px-2 py-0.5 text-xs font-semibold rounded-full ${STATUS_STYLES[rfq.status] || STATUS_STYLES.pending}`}
                          >
                            {statusLabel(rfq.status)}
                          </span>
                        </div>
                        <p className="text-sm text-foreground-secondary">
                          {t('quotes.items', { count: Number(rfq.item_count) })}
                        </p>
                        {rfq.notes && <p className="text-sm text-foreground-muted mt-1 line-clamp-1">{rfq.notes}</p>}
                        <p className="text-xs text-foreground-muted mt-1">
                          {t('quotes.submitted', {
                            date: f.date(rfq.created_at, { day: 'numeric', month: 'short', year: 'numeric' }),
                          })}
                        </p>
                      </div>
                      {rfq.status === 'converted' && rfq.converted_quotation_id && (
                        <span className="text-xs text-green-700 dark:text-green-400 font-medium shrink-0">
                          {t('quotes.quotationSent')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="px-4 sm:px-6 py-3 border-t border-border-default">
                <InfiniteFooter shown={rfqs.length} control={list} noun={t('quotes.footerNoun')} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
