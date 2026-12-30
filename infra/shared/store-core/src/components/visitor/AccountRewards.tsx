'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import AccountCoupons from '@/components/visitor/account/AccountCoupons'
import { useAccountCoupons } from '@/components/visitor/coupons/useAccountCoupons'
import { useInfiniteList, InfiniteFooter, fetchJson, type InfiniteList } from '@/components/admin/kit/infinite'
import { RewardsBodySkeleton } from '@/components/visitor/skeletons/account'
import Ltr from '@/components/ui/Ltr'

interface Tier {
  key: string
  name: string
  minPoints: number
  multiplier: number
}

interface HistoryEntry {
  id: string
  delta: number
  reason: string
  orderNumber: string | null
  couponCode: string | null
  createdAt: string
}

interface Page<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

interface RewardsData {
  enabled: boolean
  eligible?: boolean
  tier: { key: string; name: string; multiplier: number }
  nextTier: { key: string; name: string; minPoints: number; pointsToGo: number } | null
  points: number
  lifetimePoints: number
  pending: { points: number; nextCreditAt: string | null }
  history: Page<HistoryEntry>
  program: {
    rupeesPerPoint: number
    pointValue: number
    minRedeemPoints: number
    creditDelayDays: number
    tiers: Tier[]
  }
}

const TIER_STYLES: Record<string, string> = {
  bronze: 'from-amber-200 to-amber-100 text-amber-900 dark:from-amber-900/40 dark:to-amber-800/20 dark:text-amber-200',
  // theme-exempt: silver is the tier's own metal colour, not a theme neutral
  silver: 'from-slate-200 to-slate-100 text-slate-800 dark:from-slate-700/60 dark:to-slate-600/30 dark:text-slate-100',
  gold: 'from-yellow-200 to-amber-100 text-yellow-900 dark:from-yellow-900/40 dark:to-amber-800/20 dark:text-yellow-200',
  platinum: 'from-indigo-200 to-violet-100 text-indigo-900 dark:from-indigo-900/40 dark:to-violet-800/20 dark:text-indigo-200',
}

const TIER_BADGE: Record<string, string> = {
  bronze: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  // theme-exempt: silver is the tier's own metal colour, not a theme neutral
  silver: 'bg-slate-200 text-slate-700 dark:bg-slate-700/50 dark:text-slate-200',
  gold: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300',
  platinum: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300',
}

const CARD = 'ui-card bg-surface-elevated rounded-xl shadow-sm border border-border-default p-5 sm:p-6'

const money = (fmt: Formatters, amount: number) => fmt.money(amount, { fractionDigits: Number.isInteger(amount) ? 0 : 2 })

const dayOf = (fmt: Formatters, iso: string) => fmt.date(iso, { day: 'numeric', month: 'short', year: 'numeric' })

// i18n-keys: account.rewards.tierNames.*
function tierLabel(tier: { key: string; name: string }, t: ReturnType<typeof useTranslations>): string {
  const key = `rewards.tierNames.${tier.key}`
  return t.has(key) ? t(key) : tier.name
}

function historyLabel(entry: HistoryEntry, t: ReturnType<typeof useTranslations>): string {
  const number = entry.orderNumber
  const code = entry.couponCode
  switch (entry.reason) {
    case 'order_earn':
      return number ? t('rewards.history.earn', { number }) : t('rewards.history.earnNoOrder')
    case 'order_reversal':
      return number ? t('rewards.history.reversal', { number }) : t('rewards.history.reversalNoOrder')
    case 'redeem':
      return code ? t('rewards.history.redeem', { code }) : t('rewards.history.redeemNoCode')
    case 'redeem_refund':
      return code ? t('rewards.history.refund', { code }) : t('rewards.history.refundNoCode')
    // The linked order is the friend's, so its number is never shown to the referrer.
    case 'referral':
      return t('rewards.history.referral')
    case 'referral_reversal':
      return t('rewards.history.referralReversal')
    default:
      return t('rewards.history.adjustment')
  }
}

function TierCard({ data }: { data: RewardsData }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  const currentMin = data.program.tiers.find(tier => tier.key === data.tier.key)?.minPoints ?? 0
  const span = data.nextTier ? Math.max(1, data.nextTier.minPoints - currentMin) : 1
  const progress = data.nextTier
    ? Math.min(100, Math.max(0, ((Math.max(0, data.lifetimePoints) - currentMin) / span) * 100))
    : 100

  return (
    <div className={`ui-card relative overflow-hidden rounded-xl border border-border-default shadow-sm bg-gradient-to-br ${TIER_STYLES[data.tier.key] ?? TIER_STYLES.bronze}`}>
      <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          {/* theme-exempt: white tint over the tier-coloured card */}
          <span className="ui-badge inline-block px-3 py-1 rounded-full text-xs font-semibold bg-white/60 dark:bg-black/30">
            {t('rewards.tierBadge', { name: tierLabel(data.tier, t) })}
          </span>
          {data.tier.multiplier > 1 && (
            <span className="text-xs font-medium opacity-80">{t('rewards.multiplierPoints', { multiplier: String(data.tier.multiplier) })}</span>
          )}
        </div>

        <p className="mt-4 text-4xl font-bold tabular-nums">{fmt.number(Math.max(0, data.points))}</p>
        <p className="text-sm opacity-80">
          {t('rewards.available', { value: money(fmt, Math.max(0, data.points) * data.program.pointValue) })}
        </p>

        <div className="mt-5">
          {/* theme-exempt: white tint over the tier-coloured card */}
          <div className="h-2 rounded-full bg-white/50 dark:bg-black/30 overflow-hidden">
            <div className="h-full rounded-full bg-current opacity-70" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-sm opacity-80">
            {data.nextTier
              ? t('rewards.toNext', { points: fmt.number(data.nextTier.pointsToGo), name: tierLabel(data.nextTier, t) })
              : t('rewards.highest')}
          </p>
        </div>

        {data.pending.points > 0 && (
          <p className="mt-4 text-sm opacity-80 border-t border-current/20 pt-3">
            {data.pending.nextCreditAt
              ? t('rewards.pendingNext', {
                  points: fmt.number(data.pending.points),
                  date: dayOf(fmt, data.pending.nextCreditAt),
                })
              : t('rewards.pending', { points: fmt.number(data.pending.points) })}
          </p>
        )}
      </div>
    </div>
  )
}

function RedeemCard({ data, onRedeemed }: { data: RewardsData; onRedeemed: () => void }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  const { showToast } = useToast()
  const [input, setInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { minRedeemPoints, pointValue } = data.program
  const points = /^\d+$/.test(input) ? parseInt(input, 10) : 0
  const canRedeem = data.points >= minRedeemPoints
  const valid = points >= minRedeemPoints && points <= data.points

  const redeem = async () => {
    if (!valid || submitting) return
    setSubmitting(true)
    try {
      const res = await fetch('/api/user/loyalty/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ points }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        showToast(body?.error || t('rewards.redeem.failed'), 'error')
        return
      }
      showToast(t('rewards.redeem.ready', { code: body.code }), 'success')
      setInput('')
      onRedeemed()
    } catch {
      showToast(t('rewards.redeem.failed'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className={CARD}>
      <h2 className="ui-heading font-semibold text-foreground">{t('rewards.redeem.title')}</h2>
      <p className="mt-1 text-sm text-foreground-secondary">
        {t('rewards.redeem.intro', { value: money(fmt, pointValue), points: fmt.number(minRedeemPoints) })}
      </p>
      {canRedeem ? (
        <div className="mt-4 flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="sm:flex-1">
            <label htmlFor="redeem-points" className="block text-xs font-medium text-foreground-secondary mb-1">
              {t('rewards.redeem.label')}
            </label>
            <input
              id="redeem-points"
              inputMode="numeric"
              value={input}
              onChange={e => setInput(e.target.value.replace(/\D/g, '').slice(0, 7))}
              placeholder={String(minRedeemPoints)}
              className="ui-input w-full sm:w-40 px-3 py-2 max-md:h-control rounded-lg border border-border-default bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
          </div>
          <button
            type="button"
            onClick={redeem}
            disabled={!valid || submitting}
            className="ui-btn w-full sm:w-auto min-h-control md:min-h-0 px-4 py-2 rounded-lg bg-accent-500 text-white text-sm font-medium hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting
              ? t('rewards.redeem.creating')
              : valid
                ? t('rewards.redeem.getValue', { value: money(fmt, points * pointValue) })
                : t('rewards.redeem.get')}
          </button>
          {input !== '' && !valid && (
            <p className="w-full text-xs text-red-600 dark:text-red-400">
              {points > data.points
                ? t('rewards.redeem.tooMany')
                : t('rewards.redeem.minimum', { points: fmt.number(minRedeemPoints) })}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-4 text-sm text-foreground-muted">
          {t('rewards.redeem.needMore', { points: fmt.number(minRedeemPoints - Math.max(0, data.points)) })}
        </p>
      )}
    </div>
  )
}

function HowItWorks({ program }: { program: RewardsData['program'] }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  return (
    <div className={CARD}>
      <h2 className="ui-heading font-semibold text-foreground">{t('rewards.how.title')}</h2>
      <ul className="mt-3 space-y-1.5 text-sm text-foreground-secondary list-disc ps-5">
        <li>{t('rewards.how.earn', { amount: money(fmt, program.rupeesPerPoint) })}</li>
        <li>
          {program.creditDelayDays > 0
            ? t('rewards.how.delayed', { days: program.creditDelayDays })
            : t('rewards.how.onDelivery')}
        </li>
        <li>{t('rewards.how.returns')}</li>
        <li>{t('rewards.how.tierRule')}</li>
      </ul>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-start text-xs uppercase tracking-wide text-foreground-muted">
              <th className="py-2 pe-4 font-medium">{t('rewards.how.tier')}</th>
              <th className="py-2 pe-4 font-medium">{t('rewards.how.pointsNeeded')}</th>
              <th className="py-2 font-medium">{t('rewards.how.rate')}</th>
            </tr>
          </thead>
          <tbody>
            {program.tiers.map(tier => (
              <tr key={tier.key} className="border-t border-border-default text-foreground-secondary">
                <td className="py-2 pe-4">
                  <span className={`ui-badge inline-block px-2 py-0.5 rounded-full text-xs font-medium ${TIER_BADGE[tier.key] ?? TIER_BADGE.bronze}`}>
                    {tierLabel(tier, t)}
                  </span>
                </td>
                <td className="py-2 pe-4">{fmt.number(tier.minPoints)}</td>
                <td className="py-2">{tier.multiplier}x</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function History({ list }: { list: InfiniteList<HistoryEntry> }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  return (
    <div className={CARD}>
      <h2 className="ui-heading font-semibold text-foreground">{t('rewards.history.title')}</h2>
      {(list.total ?? 0) === 0 && !list.loading ? (
        <p className="mt-3 text-sm text-foreground-muted">
          {t('rewards.history.empty')}
        </p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-border-default">
            {list.rows.map(entry => (
              <li key={entry.id} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-sm text-foreground">{historyLabel(entry, t)}</p>
                  <p className="text-xs text-foreground-muted">{dayOf(fmt, entry.createdAt)}</p>
                </div>
                <span
                  className={`text-sm font-semibold whitespace-nowrap tabular-nums ${
                    entry.delta > 0 ? 'text-green-600 dark:text-green-400' : 'text-foreground-secondary'
                  }`}
                >
                  <Ltr>
                    {entry.delta > 0 ? '+' : ''}
                    {fmt.number(entry.delta)}
                  </Ltr>
                </span>
              </li>
            ))}
          </ul>
          <InfiniteFooter shown={list.rows.length} control={list} noun={t('rewards.history.footerNoun')} />
        </>
      )}
    </div>
  )
}

export default function AccountRewards() {
  const t = useTranslations('account')
  const { user, isLoading: authLoading } = useAuth()
  const router = useLocaleRouter()
  const [data, setData] = useState<RewardsData | null>(null)
  const [failed, setFailed] = useState(false)

  // Page 1 of history also seeds the surrounding tier / stats so the shell renders
  // without a separate initial fetch.
  const history = useInfiniteList<HistoryEntry>({
    key: user ? `rewards-history-${user.id}` : null,
    pageSize: 20,
    fetchPage: async (page, signal) => {
      try {
        const d = await fetchJson<RewardsData>(`/api/user/loyalty?historyPage=${page}&couponPage=1`, signal)
        if (page === 1) {
          setData(d)
          setFailed(false)
        }
        // A disabled or ineligible programme answers without history.
        return { rows: d.history?.items ?? [], total: d.history?.total ?? 0 }
      } catch (e) {
        if (page === 1) setFailed(true)
        throw e
      }
    },
    getKey: e => e.id,
  })

  // Personal coupons don't depend on the loyalty programme, so they show even when it is off.
  const [couponsKey, setCouponsKey] = useState(0)
  const { coupons } = useAccountCoupons(!!user, { reloadKey: couponsKey })

  useEffect(() => {
    if (authLoading) return
    if (!user) router.push('/login?redirect=/account/rewards')
  }, [user, authLoading, router])

  const loading = authLoading || (history.loading && !data)
  const unavailable = !loading && (failed || !data || !data.enabled || data.eligible === false)
  const reload = () => {
    history.reload()
    setCouponsKey(k => k + 1)
  }

  return (
    <div className="bg-surface min-h-screen">
      <AccountMobileHeader />
      <div className="container mx-auto px-4 pt-4 pb-10">
        {loading ? (
          <RewardsBodySkeleton />
        ) : unavailable || !data ? (
          <div className="space-y-4">
            {(failed || coupons?.length === 0) && (
              <div className={`${CARD} text-center py-12`}>
                <p className="text-foreground font-medium">
                  {failed ? t('rewards.loadFailed') : t('rewards.unavailable')}
                </p>
                <LocaleLink href="/account" className="mt-3 inline-block text-sm text-accent-600 hover:text-accent-700 max-md:relative max-md:hit-44">
                  {t('rewards.back')}
                </LocaleLink>
              </div>
            )}
            <AccountCoupons coupons={coupons ?? []} />
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
            <div className="min-w-0 space-y-4 lg:col-span-2">
              <TierCard data={data} />
              <RedeemCard data={data} onRedeemed={reload} />
              <AccountCoupons coupons={coupons ?? []} />
              <History list={history} />
            </div>
            <div className="min-w-0 lg:sticky lg:top-4">
              <HowItWorks program={data.program} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
