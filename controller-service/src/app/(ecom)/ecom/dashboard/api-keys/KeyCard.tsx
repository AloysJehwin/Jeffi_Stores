'use client'

import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { motion, useReducedMotion } from 'motion/react'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import CopyButton from './CopyButton'

export interface Key { id: string; name: string; key_prefix: string; scopes: string[]; status: string; last_used_at: string | null; created_at: string; requests_30d: number; spend_paise_30d: string; rate_limit_per_min?: number }

const EASE = [0.2, 0.7, 0.2, 1] as const

/** One pass of light across whatever it sits behind; the parent needs `relative isolate overflow-hidden`. */
export function Sweep() {
  const reduce = useReducedMotion()
  if (reduce) return null
  return (
    <motion.span aria-hidden className="pointer-events-none absolute inset-y-0 start-0 -z-10 w-1/3 -skew-x-12 bg-[linear-gradient(90deg,transparent,var(--org-gold-soft),transparent)]"
      initial={{ x: '-130%' }} animate={{ x: '430%' }} transition={{ duration: 1.2, delay: 0.3, ease: 'easeInOut' }} />
  )
}

/** A key's card: its masked prefix, 30-day use against the workspace's, and its per-minute limit. */
export default function KeyCard({ k, index, totalRequests, onRevoke }: { k: Key; index: number; totalRequests: number; onRevoke: () => void }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const reduce = useReducedMotion()
  const active = k.status === 'active'
  const share = totalRequests ? Math.round((k.requests_30d / totalRequests) * 100) : 0
  const rate = k.rate_limit_per_min
  // Twelve segments of ten requests a minute: the default limit of 120 fills them.
  const lit = rate ? Math.max(1, Math.min(12, Math.round(rate / 10))) : 0
  const label = 'text-[11px] font-semibold uppercase tracking-wider text-foreground-muted'

  return (
    <motion.li className="min-w-0" initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: Math.min(index, 8) * 0.07, ease: EASE }}>
      <article data-list-card="" className={`h-full rounded-2xl border border-border-default bg-surface p-4 ${active ? 'ecom-lift' : 'opacity-60'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-foreground" title={k.name}>{k.name}</h3>
            <p className="text-xs text-foreground-muted">{t('apiKeys.scopeCount', { count: k.scopes.length })}</p>
          </div>
          {active
            ? <button type="button" onClick={onRevoke} className="-me-2 -mt-2 min-h-11 max-md:min-h-control shrink-0 rounded-full px-3 text-xs font-semibold org-burgundy-text hover:underline ecom-focus">{t('apiKeys.revoke')}</button>
            : <span className="shrink-0 rounded-full org-sand px-2.5 py-0.5 text-xs font-semibold">{t('apiKeys.revoked')}</span>}
        </div>

        <div className="mt-3">
          <div className={label}>{t('apiKeys.columns.key')}</div>
          <div className="relative isolate mt-1 flex items-center gap-1 overflow-hidden rounded-xl org-sand ps-3 pe-1">
            <Sweep />
            <span className="flex min-w-0 flex-1 items-baseline gap-1 py-2 font-mono text-xs">
              <code className="truncate">{k.key_prefix}…</code>
              <span aria-hidden className="min-w-0 overflow-hidden whitespace-nowrap tracking-widest text-foreground-muted">••••••••••••</span>
            </span>
            <CopyButton iconOnly value={k.key_prefix} label={t('apiKeys.copyPrefix')} copiedLabel={t('apiKeys.copied')} className="ecom-hover" />
          </div>
        </div>

        <div className="mt-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className={label}>{t('apiKeys.columns.usage')}</span>
            <span className="text-xs tabular-nums text-foreground">{t('apiKeys.usageLine', { requests: String(k.requests_30d), amount: (Number(k.spend_paise_30d) / 100).toFixed(2) })}</span>
          </div>
          <div role="meter" aria-label={t('apiKeys.share', { percent: share })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}
            title={t('apiKeys.share', { percent: share })} className="mt-1.5 h-2 overflow-hidden rounded-full org-sand">
            <motion.div className="h-full rounded-full bg-[var(--org-burgundy)]" initial={reduce ? false : { width: '0%' }} animate={{ width: `${share}%` }}
              transition={{ duration: 0.8, delay: 0.2, ease: EASE }} />
          </div>
        </div>

        {!!rate && (
          <div className="mt-3">
            <div className={label}>{t('apiKeys.rateLimit', { rate })}</div>
            <div aria-hidden className="mt-1.5 grid grid-cols-12 gap-0.5">
              {Array.from({ length: 12 }, (_, i) => (
                <motion.span key={i} className={`h-2 rounded-sm ${i < lit ? 'bg-[var(--org-gold)]' : 'org-sand'}`}
                  initial={reduce ? false : { opacity: 0, scaleY: 0.2 }} animate={{ opacity: 1, scaleY: 1 }}
                  transition={{ duration: 0.4, delay: 0.25 + i * 0.04, ease: EASE }} />
              ))}
            </div>
          </div>
        )}

        <p className="mt-3 flex flex-wrap justify-between gap-x-2 text-xs text-foreground-muted">
          <span>{t('apiKeys.columns.lastUsed')}</span>
          <span className="text-foreground-secondary">{k.last_used_at ? new Date(k.last_used_at).toLocaleString(intlTag(locale), { timeZone: zone }) : '—'}</span>
        </p>
      </article>
    </motion.li>
  )
}
