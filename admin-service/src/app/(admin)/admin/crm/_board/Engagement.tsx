'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import type { CrmInsights } from '@/lib/shared/crm-insights-shared'
import { BoardCard, Figure, Meter, SERIES, SplitBar, accent, pctOf, type BoardT, useBoardFormats } from './ui'

/** Messages sent on each channel and how many customers can be reached at all. */
export function ReachCard({ reach }: { reach: CrmInsights['reach'] }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  // A store abroad writes by email only.
  const india = useStoreIsIndia()
  const channels = [
    { key: 'email', sent: reach.emailSent, failed: reach.emailFailed },
    ...(india ? [{ key: 'whatsapp', sent: reach.whatsappSent, failed: reach.whatsappFailed }, { key: 'sms', sent: reach.smsSent, failed: reach.smsFailed }] : []),
  ]
  const share = (n: number) => (reach.customers ? n / reach.customers : 0)
  const reachable = [
    { key: 'hasEmail', n: reach.hasEmail },
    { key: 'hasPhone', n: reach.hasPhone },
    { key: 'optIn', n: reach.marketingOptIn },
  ]
  return (
    <BoardCard title={t('crmBoard.reach.title')}>
      <div className="space-y-3">
        {channels.map(c => {
          const total = c.sent + c.failed
          return (
            <div key={c.key}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                {/* i18n-keys: admin.customers.crmBoard.reach.channel.* */}
                <span className="text-foreground-secondary">{t(`crmBoard.reach.channel.${c.key}`)}</span>
                <span className="tabular-nums">
                  <b className="font-semibold text-foreground">{num(c.sent)}</b>
                  {c.failed > 0 && <span className="ms-1.5 text-[11px]" style={{ color: SERIES.bad }}>{t('crmBoard.reach.failed', { n: num(c.failed) })}</span>}
                </span>
              </div>
              <SplitBar
                className="h-1.5"
                parts={total ? [{ value: c.sent, color: accent(500) }, { value: c.failed, color: SERIES.bad }] : []}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-4 space-y-2 border-t border-border-default pt-4">
        <p className="text-[11px] font-medium text-foreground-secondary">{t('crmBoard.reach.reachable', { n: num(reach.customers) })}</p>
        {reachable.map(r => (
          <div key={r.key} className="grid grid-cols-[7rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-[11px]">
            {/* i18n-keys: admin.customers.crmBoard.reach.can.* */}
            <span className="truncate text-foreground-muted">{t(`crmBoard.reach.can.${r.key}`)}</span>
            <Meter value={share(r.n)} color={SERIES.returning} />
            <span className="text-end font-semibold tabular-nums text-foreground">{pctOf(share(r.n))}</span>
          </div>
        ))}
      </div>
    </BoardCard>
  )
}

/** What customers want but have not bought: abandoned carts, wishlists and searches. */
export function IntentCard({ intent, searches }: { intent: CrmInsights['intent']; searches: CrmInsights['topSearches'] }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const value = intent.abandoned.reduce((a, b) => a + b.value, 0)
  const carts = intent.abandoned.reduce((a, b) => a + b.count, 0)
  const max = Math.max(1, ...intent.abandoned.map(a => a.count))
  return (
    <BoardCard title={t('crmBoard.intent.title')}>
      <div className="grid grid-cols-3 gap-3">
        <Figure label={t('crmBoard.intent.carts')} value={num(carts)} note={inrShort(value)} tone={carts ? SERIES.warn : undefined} />
        <Figure label={t('crmBoard.intent.wishlist')} value={num(intent.wishlistItems)} note={t('crmBoard.intent.inStock', { n: num(intent.wishlistInStock) })} />
        <Figure label={t('crmBoard.intent.saved')} value={num(intent.savedForLater)} />
      </div>
      {carts > 0 && (
        <div className="mt-4 space-y-2">
          {intent.abandoned.map((a, i) => (
            <div key={i} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-[11px]">
              {/* i18n-keys: admin.customers.crmBoard.intent.age.* */}
              <span className="truncate text-foreground-muted">{t(`crmBoard.intent.age.${i}`)}</span>
              <Meter value={a.count / max} color={SERIES.warn} />
              <span className="text-end tabular-nums text-foreground">
                <b className="font-semibold">{num(a.count)}</b> <span className="text-foreground-muted">{inrShort(a.value)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-4 border-t border-border-default pt-3">
        <p className="mb-2 text-[11px] font-medium text-foreground-secondary">{t('crmBoard.intent.searches')}</p>
        {searches.length ? (
          <div className="flex flex-wrap gap-1.5">
            {searches.slice(0, 10).map(s => (
              <span key={s.query} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] text-foreground-secondary">
                {s.query}
                <span className="tabular-nums text-foreground-muted">{num(s.count)}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-foreground-muted">{t('crmBoard.intent.noSearches')}</p>
        )}
      </div>
    </BoardCard>
  )
}

const mins = (m: number | null, t: BoardT, num: (v: number) => string) =>
  m == null ? '-' : m < 60 ? t('crmBoard.service.min', { n: Math.round(m) }) : m < 2880 ? t('crmBoard.service.hours', { n: Math.round(m / 60) }) : t('crmBoard.service.days', { count: Math.round(m / 1440), n: num(Math.round(m / 1440)) })

/** How fast the store answers and how customers rate it. */
export function ServiceCard({ service, lowReviews }: { service: CrmInsights['service']; lowReviews: number }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const waiting = service.unansweredChats + service.unansweredInbound
  return (
    <BoardCard title={t('crmBoard.service.title')}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Figure label={t('crmBoard.service.firstReply')} value={mins(service.medianFirstResponseMin, t, num)} />
        <Figure label={t('crmBoard.service.resolution')} value={mins(service.medianResolutionMin, t, num)} />
        <Figure label={t('crmBoard.service.waiting')} value={num(waiting)} tone={waiting ? SERIES.bad : undefined} note={t('crmBoard.service.waitingNote', { chats: num(service.unansweredChats), messages: num(service.unansweredInbound) })} />
        <Figure label={t('crmBoard.service.rating')} value={service.avgRating == null ? '-' : `${service.avgRating.toFixed(1)} ★`} note={t('crmBoard.service.reviews', { n: num(service.reviews), low: num(lowReviews) })} />
      </div>
      <div className="mt-auto pt-4">
        <div className="mb-1 flex justify-between text-[11px] text-foreground-muted">
          <span>{t('crmBoard.service.tickets', { opened: num(service.opened), closed: num(service.closed) })}</span>
          <span className="tabular-nums">{service.opened ? pctOf(service.closed / service.opened) : '-'}</span>
        </div>
        <Meter value={service.opened ? service.closed / service.opened : 0} color={SERIES.returning} />
      </div>
    </BoardCard>
  )
}

/** Whether there are trade customers' figures to show. */
export const hasB2b = (b2b: CrmInsights['b2b']) => b2b.pendingApprovals + b2b.openRfqs + b2b.openQuotes + b2b.creditCustomers + b2b.rfqsInRange > 0

/** Trade customers: approvals, quotes and credit. Shown only when there is any. */
export function B2bCard({ b2b }: { b2b: CrmInsights['b2b'] }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  if (!hasB2b(b2b)) return null
  return (
    <BoardCard title={t('crmBoard.b2b.title')} hint={t('crmBoard.b2b.hint')}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
        <Figure label={t('crmBoard.b2b.approvals')} value={num(b2b.pendingApprovals)} tone={b2b.pendingApprovals ? SERIES.warn : undefined} />
        <Figure label={t('crmBoard.b2b.rfqs')} value={num(b2b.openRfqs)} note={t('crmBoard.b2b.converted', { pct: b2b.conversionRate == null ? '-' : Math.round(b2b.conversionRate) })} />
        <Figure label={t('crmBoard.b2b.quotes')} value={num(b2b.openQuotes)} note={inrShort(b2b.openQuotesValue)} />
        <Figure label={t('crmBoard.b2b.credit')} value={inrShort(b2b.creditUsed)} note={t('crmBoard.b2b.creditOf', { limit: inrShort(b2b.creditLimitTotal), n: num(b2b.creditCustomers) })} />
      </div>
    </BoardCard>
  )
}

