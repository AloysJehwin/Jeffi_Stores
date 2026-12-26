'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import Ltr from '@/components/ui/Ltr'

interface UserResult {
  id: string
  full_name: string
  email: string
}

interface Props {
  onAdd: (user: UserResult) => Promise<void>
  existingIds?: Set<string>
  couponId?: string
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

type PickerMode = 'search' | 'segment' | 'score'
type BulkSource = { kind: 'all' } | { kind: 'segment'; segment: string } | { kind: 'score'; range: string }

export default function CouponUserPicker({ onAdd, existingIds = new Set() }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [pickerMode, setPickerMode] = useState<PickerMode>('search')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<UserResult[]>([])
  const [loading, setLoading] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)
  const [bulkLoading, setBulkLoading] = useState(false)
  const { showToast } = useToast()
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const search = useCallback((val: string) => {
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
        setResults(data.results || [])
      } finally {
        setLoading(false)
      }
    }, 300)
  }, [])

  useEffect(() => {
    if (pickerMode === 'search') search(q)
  }, [q, search, pickerMode])

  async function handleAdd(user: UserResult) {
    setAdding(user.id)
    try {
      await onAdd(user)
      setResults(prev => prev.filter(r => r.id !== user.id))
    } finally {
      setAdding(null)
    }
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
    try {
      const res = await fetch(`/api/admin/coupons/user-pool?${params}`)
      const data = await res.json()
      if (!res.ok) {
        showToast(t('coupons.userPicker.error', { error: String(data.error) }), 'error')
        return
      }
      const users: UserResult[] = (data.users || []).filter((u: UserResult) => !existingIds.has(u.id))
      if (users.length === 0) {
        showToast(noneMessage(source), 'info')
      } else {
        for (const u of users) {
          await onAdd(u)
        }
        showToast(addedMessage(source, users.length), 'success')
      }
    } finally {
      setBulkLoading(false)
    }
  }

  const tabClass = (m: PickerMode) =>
    `px-3 h-control-sm text-xs font-medium rounded-md transition-colors ${
      pickerMode === m
        ? 'bg-accent-500 text-white'
        : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default'
    }`

  return (
    <div className="space-y-2">
      {/* Mode tabs */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button type="button" className={tabClass('search')} onClick={() => setPickerMode('search')}>
          {tc('actions.search')}
        </button>
        <button type="button" className={tabClass('segment')} onClick={() => setPickerMode('segment')}>
          {t('coupons.userPicker.bySegment')}
        </button>
        <button type="button" className={tabClass('score')} onClick={() => setPickerMode('score')}>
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
      {pickerMode === 'search' && (
        <>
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
          </div>
          {results.length > 0 && (
            <div className="border border-border-secondary rounded-lg overflow-hidden">
              {results.map(u => {
                const already = existingIds.has(u.id)
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between px-3 py-2.5 bg-surface hover:bg-surface-secondary text-sm border-b border-border-secondary last:border-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground" title={u.full_name?.trim() || undefined}>{u.full_name?.trim() || '—'}</p>
                      <p className="truncate text-xs text-foreground-muted" title={u.email}><Ltr>{u.email}</Ltr></p>
                    </div>
                    <button
                      type="button"
                      disabled={already || adding === u.id}
                      onClick={() => handleAdd(u)}
                      className={`ms-3 shrink-0 px-3 py-1 text-xs font-semibold rounded-full transition-colors max-md:relative max-md:hit-44 ${
                        already
                          ? 'bg-surface-secondary text-foreground-muted cursor-default'
                          : 'bg-accent-500 hover:bg-accent-600 text-white'
                      }`}
                    >
                      {adding === u.id ? '…' : already ? t('coupons.userPicker.added') : tc('actions.add')}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Segment mode */}
      {pickerMode === 'segment' && (
        <div className="flex flex-wrap gap-2 pt-1">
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
      {pickerMode === 'score' && (
        <div className="space-y-1.5 pt-1">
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
    </div>
  )
}
