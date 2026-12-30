'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import { useInfiniteList, InfiniteFooter, fetchJson } from '@/components/admin/kit/infinite'
import { ReferralsBodySkeleton } from '@/components/visitor/skeletons/account'

type Status = 'joined' | 'rewarded' | 'reversed' | 'capped' | 'rejected'

interface Friend {
  id: string
  name: string
  status: Status
  hasOrdered: boolean
  points: number | null
  signedUpAt: string
  rewardedAt: string | null
}

interface ReferralsData {
  enabled: boolean
  eligible?: boolean
  code: string
  program: { rewardPoints: number; yearlyCap: number; qualifyDays: number }
  counts: Record<Status, number>
  pointsEarned: number
  rewardsLeftThisYear: number
  friends: { items: Friend[]; total: number; page: number; pageSize: number }
}

const CARD = 'ui-card bg-surface-elevated rounded-xl shadow-sm border border-border-default p-5 sm:p-6'

function statusChip(friend: Friend, t: ReturnType<typeof useTranslations>, fmt: Formatters): { label: string; className: string } {
  switch (friend.status) {
    case 'rewarded':
      return {
        label: t('referrals.status.rewarded', { points: fmt.number(friend.points ?? 0) }),
        className: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
      }
    case 'reversed':
      return { label: t('referrals.status.reversed'), className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' }
    case 'capped':
      return { label: t('referrals.status.capped'), className: 'bg-surface-secondary text-foreground-secondary' }
    case 'rejected':
      return { label: t('referrals.status.rejected'), className: 'bg-surface-secondary text-foreground-muted' }
    default:
      return friend.hasOrdered
        ? { label: t('referrals.status.orderPlaced'), className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' }
        : { label: t('referrals.status.joined'), className: 'bg-surface-secondary text-foreground-secondary' }
  }
}

const ICON = 'w-4 h-4 shrink-0'

function CopyIcon() {
  return (
    <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
    </svg>
  )
}

function ShareIcon() {
  return (
    <svg className={ICON} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.7 10.7l6.6-3.4m-6.6 6l6.6 3.4M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zm12 7a3 3 0 100-6 3 3 0 000 6z" />
    </svg>
  )
}

function WhatsAppIcon() {
  return (
    <svg className={ICON} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2z" />
    </svg>
  )
}

function ShareCard({ data, storeName }: { data: ReferralsData; storeName: string }) {
  const t = useTranslations('account')
  const { showToast } = useToast()
  const [link, setLink] = useState('')
  useEffect(() => setLink(`${window.location.origin}/r/${data.code}`), [data.code])
  const message = t('referrals.shareMessage', { storeName, link })
  const fmt = useStoreFormatters()
  const points = fmt.number(data.program.rewardPoints)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      showToast(t('referrals.linkCopied'), 'success')
    } catch {
      showToast(t('referrals.copyFailed'), 'error')
    }
  }

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: storeName, text: message, url: link })
      } catch {
        // dismissed
      }
      return
    }
    copy()
  }

  return (
    <div className="ui-card rounded-xl border border-border-default shadow-sm bg-gradient-to-br from-accent-100 to-accent-50 dark:from-accent-900/40 dark:to-accent-800/20 p-4 sm:p-6">
      <p className="ui-heading text-xs font-semibold uppercase tracking-wide text-accent-700 dark:text-accent-300">{t('referrals.eyebrow')}</p>
      <h1 className="ui-heading mt-1 text-lg sm:text-2xl font-bold leading-snug text-foreground">
        {t('referrals.title', { points })}
      </h1>
      <p className="mt-1 text-sm text-foreground-secondary">
        {t('referrals.subtitle')}
      </p>

      <div className="ui-card mt-4 flex items-center gap-2 rounded-lg bg-surface-elevated border border-border-default ps-3 pe-1.5 py-1.5">
        <span className="flex-1 min-w-0 truncate font-mono text-xs sm:text-sm text-foreground">{link || '…'}</span>
        <button
          type="button"
          onClick={copy}
          disabled={!link}
          aria-label={t('referrals.copyLink')}
          className="ui-btn relative hit-44 shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 max-md:min-h-control rounded-md border border-border-default text-xs sm:text-sm font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50"
        >
          <CopyIcon />
          <span>{t('referrals.copy')}</span>
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:max-w-sm">
        <a
          href={link ? `https://wa.me/?text=${encodeURIComponent(message)}` : undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-btn inline-flex items-center justify-center gap-2 px-3 py-2.5 max-md:py-2 max-md:min-h-control rounded-lg bg-green-600 text-white text-sm font-medium hover:bg-green-700"
        >
          <WhatsAppIcon />
          WhatsApp
        </a>
        <button
          type="button"
          onClick={share}
          disabled={!link}
          className="ui-btn inline-flex items-center justify-center gap-2 px-3 py-2.5 max-md:py-2 max-md:min-h-control rounded-lg bg-accent-500 text-white text-sm font-medium hover:bg-accent-600 disabled:opacity-50"
        >
          <ShareIcon />
          {t('referrals.share')}
        </button>
      </div>

      <p className="mt-3 text-xs text-foreground-muted">
        {t.rich('referrals.orCode', {
          code: data.code,
          box: chunks => (
            <span className="ui-badge inline-block px-1.5 py-0.5 rounded bg-surface-elevated border border-border-default font-mono font-semibold text-foreground">
              {chunks}
            </span>
          ),
        })}
      </p>
    </div>
  )
}

function Stats({ data }: { data: ReferralsData }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  const joined = data.counts.joined + data.counts.rewarded + data.counts.reversed + data.counts.capped
  const tiles = [
    { label: t('referrals.stats.joined'), value: joined },
    { label: t('referrals.stats.rewarded'), value: data.counts.rewarded },
    { label: t('referrals.stats.points'), value: data.pointsEarned },
    { label: t('referrals.stats.left'), value: data.rewardsLeftThisYear },
  ]
  return (
    // A 1px gap over the border colour draws the dividers for both the 2x2 and 4-across layouts.
    <div className="ui-card grid grid-cols-2 sm:grid-cols-4 gap-px rounded-xl border border-border-default bg-border-default overflow-hidden">
      {tiles.map(tile => (
        <div key={tile.label} className="bg-surface-elevated px-4 py-3">
          <p className="text-xl font-bold tabular-nums text-foreground">{fmt.number(tile.value)}</p>
          <p className="text-xs text-foreground-secondary">{tile.label}</p>
        </div>
      ))}
    </div>
  )
}

function Friends({ friendsList }: { friendsList: ReturnType<typeof useFriendsList> }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  const { rows, total } = friendsList
  return (
    <div className={CARD}>
      <h2 className="ui-heading font-semibold text-foreground">{t('referrals.friends.title')}</h2>
      {total === 0 && !friendsList.loading ? (
        <div className="mt-4 flex items-center gap-3 rounded-lg bg-surface-secondary p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-100 text-accent-700 dark:bg-accent-900/40 dark:text-accent-300">
            <ShareIcon />
          </span>
          <p className="text-sm text-foreground-secondary">
            {t('referrals.friends.empty')}
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-border-default">
            {rows.map(friend => {
              const chip = statusChip(friend, t, fmt)
              return (
                <li key={friend.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{friend.name}</p>
                    <p className="text-xs text-foreground-muted">
                      {t('referrals.friends.joinedOn', {
                        date: fmt.date(friend.signedUpAt, { day: 'numeric', month: 'short', year: 'numeric' }),
                      })}
                    </p>
                  </div>
                  <span className={`ui-badge shrink-0 px-2.5 py-1 rounded-full text-xs font-medium ${chip.className}`}>
                    {chip.label}
                  </span>
                </li>
              )
            })}
          </ul>
          <InfiniteFooter shown={rows.length} control={friendsList} noun={t('referrals.friends.footerNoun')} />
        </>
      )}
    </div>
  )
}

// Shared return type for the Friends child.
function useFriendsList(opts: Parameters<typeof useInfiniteList<Friend>>[0]) {
  return useInfiniteList<Friend>(opts)
}

function HowItWorks({ program }: { program: ReferralsData['program'] }) {
  const t = useTranslations('account')
  const fmt = useStoreFormatters()
  const points = fmt.number(program.rewardPoints)
  const steps = [
    t('referrals.how.step1'),
    t('referrals.how.step2'),
    t('referrals.how.step3', { days: program.qualifyDays, points }),
  ]
  return (
    <div className={CARD}>
      <h2 className="ui-heading font-semibold text-foreground">{t('referrals.how.title')}</h2>
      <ol className="mt-3 space-y-3">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-sm text-foreground-secondary">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-100 text-xs font-semibold text-accent-700 dark:bg-accent-900/40 dark:text-accent-300">
              {i + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      <ul className="mt-4 space-y-1.5 border-t border-border-default pt-3 text-xs text-foreground-muted list-disc ps-5">
        <li>{t('referrals.how.cap', { cap: program.yearlyCap })}</li>
        <li>{t('referrals.how.returns')}</li>
        <li>{t('referrals.how.tier')}</li>
        <li>{t('referrals.how.self')}</li>
      </ul>
      <LocaleLink href="/account/rewards" className="mt-4 inline-block text-sm font-medium text-accent-600 hover:text-accent-700">
        {t('referrals.seePoints')}
      </LocaleLink>
    </div>
  )
}

export default function AccountReferrals() {
  const t = useTranslations('account')
  const { user, isLoading: authLoading } = useAuth()
  const config = useStoreConfig()
  const router = useLocaleRouter()
  // The friends list auto-paginates; the surrounding stats come from page 1 of the same payload.
  const [staticData, setStaticData] = useState<ReferralsData | null>(null)
  const [failed, setFailed] = useState(false)

  const friendsList = useFriendsList({
    key: user ? `referrals-${user.id}` : null,
    pageSize: 20,
    fetchPage: async (page, signal) => {
      try {
        const data = await fetchJson<ReferralsData>(`/api/user/referrals?page=${page}`, signal)
        if (page === 1) {
          setStaticData(data)
          setFailed(false)
        }
        return { rows: data.friends.items, total: data.friends.total }
      } catch (e) {
        if (page === 1) setFailed(true)
        throw e
      }
    },
    getKey: f => f.id,
  })

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      router.push('/login?redirect=/account/referrals')
    }
  }, [user, authLoading, router])

  const loading = authLoading || (friendsList.loading && !staticData)
  const data = staticData
  const unavailable = !loading && (failed || !data || !data.enabled || data.eligible === false)

  return (
    <div className="bg-surface min-h-screen">
      <AccountMobileHeader />
      <div className="container mx-auto px-4 pt-4 pb-10">
        {authLoading || loading ? (
          <ReferralsBodySkeleton />
        ) : unavailable || !data ? (
          <div className={`${CARD} text-center py-12`}>
            <p className="text-foreground font-medium">
              {failed ? t('referrals.loadFailed') : t('referrals.unavailable')}
            </p>
            <LocaleLink href="/account" className="mt-3 inline-block text-sm text-accent-600 hover:text-accent-700">
              {t('referrals.back')}
            </LocaleLink>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
            <div className="min-w-0 space-y-4 lg:col-span-2">
              <ShareCard data={data} storeName={config.identity.name} />
              <Stats data={data} />
              <Friends friendsList={friendsList} />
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
