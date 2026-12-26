'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { fieldInput, fieldRow, primaryBtn } from '../onboard/ui'
import { inr, type SearchResult } from './types'
import Ltr from '@/components/ui/Ltr'

const pickBtn = 'inline-flex items-center rounded-full px-3.5 py-1.5 max-md:min-h-control text-sm font-semibold transition-colors disabled:opacity-40'

// i18n-keys: controller.ecom.domains.availability.*
const TAKEN: Record<string, string> = { TAKEN_HERE: 'taken', UNAVAILABLE_PREMIUM: 'premium', DONT_KNOW: 'unknown' }

/** Type a name, see which domains are free and what each costs a year; pick one. */
export default function DomainSearch({ onPick, picked, pickLabel, abroad = false }: { onPick: (r: SearchResult) => void; picked?: string | null; pickLabel?: string; /** For a store outside India: no .in in the hint. */ abroad?: boolean }) {
  const t = useTranslations('controller.ecom')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [suggestions, setSuggestions] = useState<SearchResult[]>([])

  async function search(e?: React.FormEvent) {
    e?.preventDefault()
    if (q.trim().length < 2) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/ecom/domains/search?q=${encodeURIComponent(q.trim())}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || t('domains.search.failed'))
        setResults(null)
        return
      }
      setResults(data.results ?? [])
      setSuggestions(data.suggestions ?? [])
    } catch {
      setError(t('domains.search.networkError'))
    } finally {
      setBusy(false)
    }
  }

  const row = (r: SearchResult) => (
    <li key={r.domain} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 ${picked === r.domain ? 'org-sand rounded-xl px-3 -mx-3' : ''}`}>
      <span className={`min-w-0 flex-1 break-all font-mono text-sm ${r.available ? 'text-foreground' : 'text-foreground-muted line-through'}`}><Ltr>{r.domain}</Ltr></span>
      {r.available ? (
        <>
          <span className="text-sm text-foreground tabular-nums">
            <span className="font-semibold">{inr(r.priceInr)}</span>
            <span className="text-foreground-muted">{t('domains.search.perYear')}</span>
          </span>
          <button type="button" onClick={() => onPick(r)} className={`${pickBtn} ${picked === r.domain ? 'org-sand-hover text-foreground border border-border-default' : 'ecom-accent-bg text-white'}`}>
            {picked === r.domain ? t('domains.search.chosen') : (pickLabel ?? t('domains.search.choose'))}
          </button>
        </>
      ) : (
        <span className="text-xs text-foreground-muted">{t(`domains.availability.${TAKEN[r.availability] ?? 'taken'}`)}</span>
      )}
    </li>
  )

  return (
    <div className="space-y-3">
      <form noValidate onSubmit={search} className="flex gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={abroad ? t('domains.search.placeholderAbroad') : t('domains.search.placeholder')} aria-label={t('domains.search.aria')} className={`${fieldInput} min-w-0 flex-1`} />
        <button type="submit" disabled={busy || q.trim().length < 2} className={`${primaryBtn} ${fieldRow}`}>
          <Search className="h-4 w-4" />
          {busy ? t('domains.search.searching') : t('domains.search.button')}
        </button>
      </form>
      {error && <p className="text-sm text-[#8a2e1f]">{error}</p>}
      {results && (
        <div>
          {results.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t('domains.search.none')}</p>
          ) : (
            <ul className="divide-y divide-border-default/60">{results.map(row)}</ul>
          )}
          {suggestions.length > 0 && (
            <>
              <div className="mt-3 text-xs uppercase tracking-widest text-foreground-muted">{t('domains.search.otherIdeas')}</div>
              <ul className="divide-y divide-border-default/60">{suggestions.map(row)}</ul>
            </>
          )}
          <p className="mt-2 text-xs text-foreground-muted">{t('domains.search.pricing')}</p>
        </div>
      )}
    </div>
  )
}
