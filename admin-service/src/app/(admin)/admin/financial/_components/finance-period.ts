'use client'

// Shared period state for every /admin/financial tab. Reads ?from&to from the URL (shared across
// tabs so switching tabs preserves the range) and writes back on change. Thin wrapper over the
// kit period helpers.

import { useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import {
  istToday,
  matchPreset,
  parsePeriod,
  presetRange,
  type Period,
  type PeriodPreset,
} from '@/lib/overview/period'

export type FinancePreset = Extract<PeriodPreset, '7d' | '30d' | 'month' | 'last_month' | '90d' | 'fy'>

export const FINANCE_PRESETS: FinancePreset[] = ['7d', '30d', 'month', 'last_month', '90d', 'fy']

const isFinancePreset = (k: PeriodPreset | null): k is FinancePreset =>
  !!k && (FINANCE_PRESETS as PeriodPreset[]).includes(k)

type Params = { get(key: string): string | null }

/** Today and the financial year's first month in the store (India's when not given). */
export type StoreDay = { today?: string; fyStartMonth?: number }

/** Resolve the active preset from URL params. Returns 'custom' when the range doesn't match a preset. */
export function parsePresetFromUrl(sp: Params, fallback: FinancePreset = '30d', day: StoreDay = {}): FinancePreset | 'custom' {
  const range = rangeFromUrl(sp, fallback, day)
  const matched = matchPreset(range, day.today, day.fyStartMonth)
  return isFinancePreset(matched) ? matched : 'custom'
}

/** Resolve the active range from URL params, falling back to `defaultPreset` when ?from/?to are missing or invalid. */
export function rangeFromUrl(sp: Params, defaultPreset: FinancePreset = '30d', day: StoreDay = {}): Period {
  return parsePeriod(sp.get('from'), sp.get('to'), day.today, defaultPreset, day.fyStartMonth)
}

export type UseFinancePeriod = {
  preset: FinancePreset | 'custom'
  range: Period
  from: string
  to: string
  parsed: Period
  setPreset: (key: FinancePreset) => void
  setRange: (range: Period) => void
}

/** Shared ?from&to state across the whole /admin/financial page. Reads on first render and keeps
 * the URL in sync via a shallow `router.replace` (scroll:false). */
export function useFinancePeriod(defaultPreset: FinancePreset = '30d'): UseFinancePeriod {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)
  const fyStartMonth = region?.fyStartMonth

  const range = rangeFromUrl(sp, defaultPreset, { today, fyStartMonth })
  const matched = matchPreset(range, today, fyStartMonth)
  const preset: FinancePreset | 'custom' = isFinancePreset(matched) ? matched : 'custom'

  const setRange = useCallback(
    (p: Period) => {
      const q = new URLSearchParams(sp.toString())
      q.set('from', p.from)
      q.set('to', p.to)
      router.replace(`${pathname}?${q}`, { scroll: false })
    },
    [sp, router, pathname]
  )

  const setPreset = useCallback(
    (key: FinancePreset) => {
      setRange(presetRange(key, today, fyStartMonth))
    },
    [setRange, today, fyStartMonth]
  )

  return { preset, range, from: range.from, to: range.to, parsed: range, setPreset, setRange }
}
