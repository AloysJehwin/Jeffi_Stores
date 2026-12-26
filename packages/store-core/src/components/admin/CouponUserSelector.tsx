'use client'

import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useTranslations } from 'next-intl'

interface UserResult {
  id: string
  full_name: string
  email: string
}

interface Props {
  name?: string
}

const SEGMENTS = [
  { key: 'vip', labelKey: 'vip', color: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  { key: 'loyal', labelKey: 'loyal', color: 'bg-purple-500/10 text-purple-700 dark:text-purple-400' },
  { key: 'b2b', labelKey: 'b2b', color: 'bg-blue-500/10 text-blue-700 dark:text-blue-400' },
  { key: 'repeat', labelKey: 'repeat', color: 'bg-green-500/10 text-green-700 dark:text-green-400' },
  { key: 'new', labelKey: 'new', color: 'bg-teal-500/10 text-teal-700 dark:text-teal-400' },
  {
    key: 'at_risk',
    labelKey: 'atRisk',
    color: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  },
  { key: 'dormant', labelKey: 'dormant', color: 'bg-surface-secondary text-foreground' },
  {
    key: 'one_time',
    labelKey: 'oneTime',
    color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400',
  },
  { key: 'lead', labelKey: 'lead', color: 'bg-pink-500/10 text-pink-700 dark:text-pink-400' },
]

const SCORE_BUCKETS = [
  { min: 80, max: 100, label: '80–100', color: 'bg-green-500/10 text-green-700 dark:text-green-400' },
  { min: 60, max: 80, label: '60–80', color: 'bg-lime-500/10 text-lime-700 dark:text-lime-400' },
  {
    min: 40,
    max: 60,
    label: '40–60',
    color: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  },
  {
    min: 20,
    max: 40,
    label: '20–40',
    color: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  },
  { min: 0, max: 20, label: '0–20', color: 'bg-red-500/10 text-red-700 dark:text-red-400' },
]

type BulkMode = 'search' | 'segment' | 'score'
type BulkSource = { kind: 'all' } | { kind: 'segment'; segment: string } | { kind: 'score'; range: string }

export default function CouponUserSelector({ name = 'eligible_user_ids' }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const ts = useTranslations('ui.select')
  const [mode, setMode] = useState<BulkMode>('search')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<UserResult[]>([])
  const [loading, setLoading] = useState(false)
  const [bulkLoading, setBulkLoading] = useState(false)
  const [bulkStatus, setBulkStatus] = useState<string | null>(null)
  const [selected, setSelected] = useState<UserResult[]>([])
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const selectedIds = useMemo(() => new Set(selected.map(u => u.id)), [selected])

  const search = useCallback(
    (val: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (val.length < 2) {
        setResults([])
        return
      }
      debounceRef.current = setTimeout(async () => {
        setLoading(true)
        try {
          const res = await fetch(`/api/admin/customers/search?q=${encodeURIComponent(val)}`)
          const data = await res.json()
          setResults((data.results || []).filter((r: UserResult) => !selectedIds.has(r.id)))
        } finally {
          setLoading(false)
        }
      }, 300)
    },
    [selectedIds]
  )

  useEffect(() => {
    if (mode === 'search') search(q)
  }, [q, search, mode])

  function addUser(u: UserResult) {
    setSelected(prev => [...prev, u])
    setResults(prev => prev.filter(r => r.id !== u.id))
    setQ('')
  }

  function removeUser(id: string) {
    setSelected(prev => prev.filter(u => u.id !== id))
  }

  function noneMessage(source: BulkSource) {
    if (source.kind === 'segment') return t('coupons.userPicker.noneFromSegment', { segment: source.segment })
    if (source.kind === 'score') return t('coupons.userPicker.noneFromScore', { range: source.range })
    return t('coupons.userPicker.noneFromAll')
  }

  function addedMessage(source: BulkSource, count: number) {
    if (source.kind === 'segment') return t('coupons.userPicker.addedFromSegment', { count, segment: source.segment })
    if (source.kind === 'score') return t('coupons.userPicker.addedFromScore', { count, range: source.range })
    return t('coupons.userPicker.addedFromAll', { count })
  }

  async function bulkFetch(params: string, source: BulkSource) {
    setBulkLoading(true)
    setBulkStatus(null)
    try {
      const res = await fetch(`/api/admin/coupons/user-pool?${params}`)
      const data = await res.json()
      if (!res.ok) {
        setBulkStatus(t('coupons.userPicker.error', { error: String(data.error) }))
        return
      }
      const users: UserResult[] = data.users || []
      const newUsers = users.filter(u => !selectedIds.has(u.id))
      if (newUsers.length === 0) {
        setBulkStatus(noneMessage(source))
      } else {
        setSelected(prev => {
          const existingIds = new Set(prev.map(u => u.id))
          return [...prev, ...newUsers.filter(u => !existingIds.has(u.id))]
        })
        setBulkStatus(addedMessage(source, newUsers.length))
      }
    } finally {
      setBulkLoading(false)
      setTimeout(() => setBulkStatus(null), 4000)
    }
  }

  const tabClass = (m: BulkMode) =>
    `px-3 h-control-sm text-xs font-medium rounded-md transition-colors ${
      mode === m ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default'
    }`

  return (
    <div className="space-y-3">
      {/* Hidden inputs */}
      {selected.map(u => (
        <input key={u.id} type="hidden" name={name} value={u.id} />
      ))}

      {/* Selected chips */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selected.map(u => (
            <span
              key={u.id}
              className="inline-flex min-w-0 max-w-full items-center gap-1.5 px-2.5 py-1 bg-accent-500/10 text-accent-500 text-xs font-medium rounded-full [overflow-wrap:anywhere]"
            >
              {u.full_name?.trim() || u.email}
              <button
                type="button"
                onClick={() => removeUser(u.id)}
                aria-label={ts('removeOption', { label: u.full_name?.trim() || u.email })}
                className="shrink-0 hover:text-red-500 transition-colors leading-none max-md:relative max-md:hit-44"
              >
                ×
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setSelected([])}
            className="inline-flex items-center gap-1 px-2.5 py-1 max-md:min-h-control text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
          >
            {t('coupons.userPicker.clearAll')}
          </button>
        </div>
      )}

      {/* Mode tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={tabClass('search')} onClick={() => setMode('search')}>
          {tc('actions.search')}
        </button>
        <button type="button" className={tabClass('segment')} onClick={() => setMode('segment')}>
          {t('coupons.userPicker.bySegment')}
        </button>
        <button type="button" className={tabClass('score')} onClick={() => setMode('score')}>
          {t('coupons.userPicker.byScore')}
        </button>
        <button
          type="button"
          disabled={bulkLoading}
          onClick={() => bulkFetch('mode=all', { kind: 'all' })}
          className="ms-auto px-3 h-control-sm text-xs font-medium bg-surface-secondary text-foreground-secondary hover:bg-border-default rounded-md transition-colors disabled:opacity-40"
        >
          {bulkLoading ? t('coupons.userPicker.loading') : t('coupons.userPicker.allUsers')}
        </button>
      </div>

      {/* Search mode */}
      {mode === 'search' && (
        <div className="relative">
          <input
            type="text"
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder={t('coupons.userPicker.searchPlaceholder')}
            className="w-full px-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
          />
          {loading && (
            <div className="absolute end-3 top-1/2 -translate-y-1/2">
              <svg className="w-4 h-4 animate-spin text-foreground-muted" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
            </div>
          )}
          {results.length > 0 && (
            <div className="border border-border-secondary rounded-lg overflow-hidden mt-1">
              {results.map(u => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => addUser(u)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 max-md:min-h-control bg-surface hover:bg-surface-secondary text-sm text-start border-b border-border-secondary last:border-0 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground truncate" title={u.full_name?.trim() || undefined}>{u.full_name?.trim() || '—'}</p>
                    <p className="text-xs text-foreground-muted truncate" title={u.email}>{u.email}</p>
                  </div>
                  <svg
                    className="w-4 h-4 text-accent-500 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Segment mode */}
      {mode === 'segment' && (
        <div className="flex flex-wrap gap-2">
          {SEGMENTS.map(seg => (
            <button
              key={seg.key}
              type="button"
              disabled={bulkLoading}
              // i18n-keys: admin.commerce.coupons.segments.*
              onClick={() => bulkFetch(`mode=segment&segment=${seg.key}`, { kind: 'segment', segment: t(`coupons.segments.${seg.labelKey}`) })}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors disabled:opacity-40 hover:opacity-80 max-md:relative max-md:hit-44 ${seg.color}`}
            >
              {/* i18n-keys: admin.commerce.coupons.segments.* */}
              {t(`coupons.segments.${seg.labelKey}`)}
            </button>
          ))}
        </div>
      )}

      {/* Score mode */}
      {mode === 'score' && (
        <div className="space-y-2">
          <p className="text-xs text-foreground-muted">{t('coupons.userPicker.scoreHint')}</p>
          <div className="flex flex-wrap gap-2">
            {SCORE_BUCKETS.map(b => (
              <button
                key={b.label}
                type="button"
                disabled={bulkLoading}
                onClick={() => bulkFetch(`mode=score&score_min=${b.min}&score_max=${b.max}`, { kind: 'score', range: b.label })}
                className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors disabled:opacity-40 hover:opacity-80 max-md:relative max-md:hit-44 ${b.color}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Status message */}
      {bulkStatus && <p className="text-xs text-foreground-secondary">{bulkStatus}</p>}

      {selected.length > 0 && (
        <p className="text-xs text-foreground-muted">
          {t('coupons.userPicker.selectedCount', { count: selected.length })}
        </p>
      )}
    </div>
  )
}
