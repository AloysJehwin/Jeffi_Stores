'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Link2, Search, Unlink } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, badgeCls, FormButton, useActionToast, type Tone } from '@/components/admin/kit'
import { useOverviewData } from '@/components/admin/overview/kit'
import type { BankLinkRow, BankSuggestion, BankTxnDetail, MatchTier, SuggestionRecord } from '@/lib/finance/bank-reconciliation/types'
import { amountOf, errorKey, linkHref, rupees, useDay } from './bank-ui'

const TIER_TONE: Record<MatchTier, Tone> = { sure: 'green', likely: 'amber', possible: 'muted' }
const h3 = 'mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted'

/** Linked records, the engine's suggestions and a search to link anything by hand. */
export function LinkPanel({ line, onChanged }: { line: BankTxnDetail; onChanged: (next: BankTxnDetail | null) => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [busy, setBusy] = useState<string | null>(null)
  const open = amountOf(line) - line.matchedPaise
  const closed = line.status === 'ignored' || !!line.category
  const canLink = canWrite && !closed && open > 0
  const sugg = useOverviewData<{ suggestions: BankSuggestion[] }>(!closed && open > 0 ? `/api/admin/financial/bank/transactions/${line.id}/suggestions?open=${open}` : null)

  async function link(records: SuggestionRecord[], key: string) {
    setBusy(key)
    const r = await api<BankTxnDetail>(`/api/admin/financial/bank/transactions/${line.id}/links`, { method: 'POST', json: { records: records.map(x => ({ type: x.type, id: x.id })) } })
    setBusy(null)
    if (!r.ok) return toast.error(t(errorKey(r.data.error)))
    toast.success(t('drawer.linked'))
    onChanged(r.data)
  }

  async function unlink(l: BankLinkRow) {
    setBusy(l.id)
    const r = await api<BankTxnDetail>(`/api/admin/financial/bank/transactions/${line.id}/links?matchId=${l.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) return toast.error(t(errorKey(r.data.error)))
    toast.success(t('drawer.unlinked'))
    onChanged(r.data)
  }

  return (
    <>
      <section>
        <h3 className={h3}>{t('drawer.links')}</h3>
        {!line.links.length ? (
          <p className="text-sm text-foreground-muted">{t('drawer.noLinks')}</p>
        ) : (
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {line.links.map(l => (
              <li key={l.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                <RecordText type={l.type} label={l.label} href={l.href} party={l.party} />
                <div className="shrink-0 text-end">
                  <p className="tabular-nums text-foreground">{rupees(l.amountPaise)}</p>
                  <p className="text-[11px] text-foreground-muted">{l.source === 'auto' ? t('drawer.auto') : t('drawer.manual')}</p>
                </div>
                {canWrite && (
                  <button type="button" disabled={busy === l.id} onClick={() => unlink(l)} aria-label={t('drawer.unlink')} title={t('drawer.unlink')} className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary disabled:opacity-50">
                    <Unlink className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {!closed && open > 0 && (
        <section>
          <h3 className={h3}>{t('drawer.suggestions')}</h3>
          {sugg.loading ? (
            <div className="h-16 animate-pulse rounded-lg bg-surface-secondary" />
          ) : !sugg.data?.suggestions.length ? (
            <p className="text-sm text-foreground-muted">{t('drawer.noSuggestions')}</p>
          ) : (
            <div className="space-y-2">
              {sugg.data.suggestions.map((s, i) => (
                <div key={i} className="rounded-lg border border-border-default p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {/* i18n-keys: admin.commerce.financial.bank.tiers.* */}
                    <span className={badgeCls(TIER_TONE[s.tier])}>{t(`tiers.${s.tier}`)}</span>
                    {s.reasons.map(r => (
                      <span key={r} className="rounded bg-surface-secondary px-1.5 py-0.5 text-[11px] text-foreground-secondary">
                        {/* i18n-keys: admin.commerce.financial.bank.reasons.* */}
                        {t(`reasons.${r}`)}
                      </span>
                    ))}
                  </div>
                  <ul className="space-y-1.5">
                    {s.records.map(rec => (
                      <li key={`${rec.type}:${rec.id}`} className="flex items-start gap-3 text-sm">
                        <RecordText type={rec.type} label={rec.label} href={rec.href} party={rec.party} date={rec.date} />
                        <span className="shrink-0 tabular-nums text-foreground">{rupees(rec.remainingPaise)}</span>
                      </li>
                    ))}
                  </ul>
                  {canLink && (
                    <div className="mt-2 flex justify-end">
                      <FormButton type="button" icon={Link2} pending={busy === `s${i}`} onClick={() => link(s.records, `s${i}`)}>
                        {s.records.length > 1 ? t('drawer.linkAll', { count: s.records.length }) : t('drawer.link')}
                      </FormButton>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {canLink && <ManualLink lineId={line.id} open={open} busy={busy} onLink={link} />}
    </>
  )
}

function ManualLink({ lineId, open, busy, onLink }: { lineId: string; open: number; busy: string | null; onLink: (r: SuggestionRecord[], key: string) => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<SuggestionRecord[] | null>(null)

  useEffect(() => {
    const s = q.trim()
    if (s.length < 2) return setRows(null)
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      fetch(`/api/admin/financial/bank/transactions/${lineId}/suggestions?q=${encodeURIComponent(s)}`, { signal: ctl.signal, credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .then(j => setRows(Array.isArray(j?.records) ? j.records : []))
        .catch(() => {})
    }, 250)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [q, lineId])

  return (
    <section>
      <h3 className={h3}>{t('drawer.search')}</h3>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('drawer.searchHint')}
          aria-label={t('drawer.search')}
          className="field-md w-full border border-border-default bg-surface-elevated ps-9 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
        />
      </div>
      {rows && (
        <ul className="mt-1 max-h-72 divide-y divide-border-default overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-sm">
          {!rows.length && <li className="px-3 py-3 text-sm text-foreground-muted">{t('drawer.searchEmpty')}</li>}
          {rows.map(rec => (
            <li key={`${rec.type}:${rec.id}`} className="flex items-start gap-3 px-3 py-2.5 text-sm">
              <RecordText type={rec.type} label={rec.label} href={rec.href} party={rec.party} date={rec.date} />
              <div className="shrink-0 text-end">
                <p className={`tabular-nums ${rec.remainingPaise === open ? 'font-semibold text-green-600 dark:text-green-400' : 'text-foreground'}`}>{rupees(rec.remainingPaise)}</p>
                <button type="button" disabled={busy === `m:${rec.id}`} onClick={() => onLink([rec], `m:${rec.id}`)} className="mt-1 text-xs font-medium text-accent-600 hover:underline disabled:opacity-50">
                  {t('drawer.link')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function RecordText({ type, label, href, party, date }: { type: string; label: string; href: string | null; party: string | null; date?: string }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const day = useDay()
  const url = linkHref(href)
  return (
    <div className="min-w-0 flex-1">
      {/* i18n-keys: admin.commerce.financial.bank.records.* */}
      <p className="text-[11px] uppercase tracking-wide text-foreground-muted">{t(`records.${type}`)}</p>
      {url ? (
        <Link href={url} className="block truncate text-accent-600 hover:underline" title={label}>
          {label}
        </Link>
      ) : (
        <p className="truncate text-foreground" title={label}>
          {label}
        </p>
      )}
      {(party || date) && <p className="truncate text-xs text-foreground-muted">{[party, date ? day(date) : null].filter(Boolean).join(' · ')}</p>}
    </div>
  )
}
