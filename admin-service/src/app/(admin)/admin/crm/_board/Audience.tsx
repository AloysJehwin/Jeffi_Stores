'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatNumber } from '@jeffi/i18n'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { Dialog, LoadingLines, Pager, usePagedList } from '@/components/admin/kit'
import CrmMailerPanel from '../CrmMailerPanel'
import { AdminLink, PersonRow, ScorePill, useBoardFormats } from './ui'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export interface Mailing {
  segmentKey: string
  /** English, saved as the message title; `name` is what is shown. */
  label: string
  name: string
  count: number
}

/** A list of customers beside the mailer that writes to their segment (the mailer only with mailer:write). */
export function AudienceDialog({ title, description, mailing, onClose, children }: { title: string; description: string; mailing: Mailing; onClose: () => void; children: ReactNode }) {
  const t = useTranslations('admin.customers')
  const canMail = useHasScope('mailer:write')
  return (
    <Dialog open onClose={onClose} title={title} description={description} size="full" zIndex="z-[300]">
      <div className="flex min-h-0 flex-1 flex-col divide-y divide-border-default overflow-y-auto md:flex-row md:divide-x md:divide-y-0 md:overflow-hidden">
        <div className={`flex flex-col ${canMail ? 'shrink-0 md:w-2/5' : 'flex-1'}`}>
          <div className="shrink-0 border-b border-border-default px-6 pb-2 pt-4">
            <h3 className="text-sm font-semibold text-foreground">{t('crm.common.customers')}</h3>
          </div>
          {children}
        </div>
        {canMail && (
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between gap-3 px-6 pb-2 pt-4">
              <h3 className="text-sm font-semibold text-foreground">{t('crm.common.sendMessage')}</h3>
              <AdminLink href={`/admin/customers?segment=${mailing.segmentKey}`} onClick={onClose} className="text-xs font-medium text-accent-500 hover:text-accent-600">
                {t('crm.common.viewAllInCustomers')}
              </AdminLink>
            </div>
            <div className="flex-1 overflow-y-auto px-6 pb-6">
              <CrmMailerPanel segmentKey={mailing.segmentKey} segmentLabel={mailing.label} segmentName={mailing.name} recipientCount={mailing.count} onClose={onClose} />
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}

interface Customer {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  lifetime_value: number
  order_count: number
  last_order_at: string | null
  health_score: number | null
}

/** A whole segment, paged from the customers API. */
export function SegmentDialog({ mailing, onClose }: { mailing: Mailing; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  // Abroad the lifetime value is in the store's currency and days on its clock; India's lines read as before.
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const { inr } = useBoardFormats()
  const list = usePagedList<Customer>({
    key: mailing.segmentKey,
    fetchPage: async (page, signal) => {
      const r = await fetch(`/api/admin/customers?segment=${mailing.segmentKey}&limit=10&page=${page}`, { credentials: 'include', signal })
      if (!r.ok) throw new Error(t('crm.segments.loadFailed'))
      const d = await r.json()
      return { rows: d.customers || [], total: d.total }
    },
  })
  const detail = (c: Customer) =>
    [
      c.lifetime_value > 0 &&
        (india ? t('crm.segments.ltv', { amount: formatNumber(Math.round(c.lifetime_value)) }) : t('crm.abroad.ltv', { amount: inr(c.lifetime_value) })),
      c.order_count > 0 && t('crm.segments.orders', { count: Number(c.order_count), n: String(c.order_count) }),
      c.last_order_at && t('crm.segments.last', { date: india ? formatDate(c.last_order_at, locale) : f.date(c.last_order_at) }),
    ]
      .filter(Boolean)
      .join(' · ') || c.email
  return (
    <AudienceDialog title={mailing.name} description={t('crm.segments.description', { n: india ? formatNumber(mailing.count) : f.number(mailing.count) })} mailing={mailing} onClose={onClose}>
      <div className="flex-1 overflow-y-auto px-6 py-3">
        {list.loading ? (
          <LoadingLines lines={8} />
        ) : list.error ? (
          <p className="py-4 text-sm text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{list.error}</p>
        ) : list.rows.length === 0 ? (
          <p className="py-4 text-sm text-foreground-muted">{t('crm.segments.noneFound')}</p>
        ) : (
          list.rows.map(c => (
            <PersonRow key={c.id} id={c.id} name={[c.first_name, c.last_name].filter(Boolean).join(' ') || c.email} detail={detail(c)} right={c.health_score != null ? <ScorePill score={c.health_score} /> : undefined} />
          ))
        )}
      </div>
      <div className="shrink-0 px-6 pb-3">
        <Pager control={list.pager} noun={t('crm.common.customersNoun')} />
      </div>
    </AudienceDialog>
  )
}
