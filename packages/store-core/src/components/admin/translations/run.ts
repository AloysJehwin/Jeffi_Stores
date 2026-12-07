'use client'

// What the Translations tab, the glossary and the ask-on-save dialog share: running a request to its end (the API does
// a bounded step per call), what a language still needs, and what AI would cost.
import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import type { PanelRow, TranslateOutcome, TranslationPanel } from '@/lib/i18n/content/admin'
import type { TranslationEngine } from '@/lib/i18n/content/queue'
import type { ContentEntityName } from '@/lib/i18n/content/registry'

export type RunBody = {
  entity: ContentEntityName
  id: string
  engine: TranslationEngine
  fields?: string[]
  locale?: string
  force?: boolean
}

export type RunResult = {
  translated: number
  failed: number
  chargedInr: number
  /** 'error': the request itself was refused (`error` says why). */
  stoppedBy: TranslateOutcome['stoppedBy'] | 'error'
  error?: string
}

const MAX_STEPS = 60

/** Fired when translations changed outside the open tab (the ask-on-save dialog). */
export const TRANSLATIONS_CHANGED = 'jeffi:translations-changed'

export async function runTranslations(bodies: RunBody[]): Promise<RunResult> {
  const total: RunResult = { translated: 0, failed: 0, chargedInr: 0, stoppedBy: 'empty' }
  for (const body of bodies) {
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await api<TranslateOutcome>('/api/admin/translations', { method: 'POST', json: step ? { ...body, resume: true } : body }).catch(() => null)
      if (!res?.ok) return { ...total, stoppedBy: 'error', error: res?.data?.error }
      const out = res.data
      total.translated += out.translated
      total.failed += out.failed
      total.chargedInr = Math.round((total.chargedInr + out.chargedInr) * 100) / 100
      if (out.stoppedBy === 'wallet' || out.stoppedBy === 'engine' || out.stoppedBy === 'off') return { ...total, stoppedBy: out.stoppedBy }
      if (!out.remaining || !(out.translated + out.failed)) break
    }
  }
  return total
}

export const inr = (n: number) => `₹${(n > 0 && n < 0.01 ? 0.01 : n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

/** Whether a request with this engine would translate the text again (queue.ts planRequest, without `force`). */
export function needsTranslation(row: PanelRow | undefined, engine: TranslationEngine): boolean {
  if (!row) return true
  if (row.origin === 'human') return false
  return row.status !== 'ready' || row.sourceChanged || row.wrongScript || (engine === 'ai' && row.engine === 'free')
}

/** The texts of one language a request would translate, and about what AI would charge for them. */
export function outstanding(panel: TranslationPanel, locale: string, engine: TranslationEngine, only?: string[]): { fields: string[]; costInr: number } {
  const rows = new Map(panel.rows.filter(r => r.locale === locale).map(r => [r.field, r]))
  const fields = panel.fields
    .filter(f => f.source && f.policy !== 'keep' && (!only?.length || only.includes(f.field)) && needsTranslation(rows.get(f.field), engine))
    .map(f => f.field)
  return { fields, costInr: fields.reduce((sum, f) => sum + (panel.price[f] ?? 0), 0) }
}

/** Runs the requests and reports the outcome, charge included, as a toast. */
export function useRunTranslation(): (bodies: RunBody[]) => Promise<RunResult> {
  const t = useTranslations('admin.content.translations.run')
  const toast = useActionToast()
  return useCallback(
    async (bodies: RunBody[]) => {
      const result = await runTranslations(bodies)
      const done = result.translated ? t('done', { count: result.translated }) : ''
      const charged = result.chargedInr > 0 ? t('charged', { amount: inr(result.chargedInr) }) : ''
      const missed = result.failed ? t('failedSome', { count: result.failed }) : ''
      const stopped =
        result.stoppedBy === 'error' ? (result.error ?? t('failed'))
        : result.stoppedBy === 'wallet' ? t('wallet')
        : result.stoppedBy === 'engine' ? t('engine')
        : result.stoppedBy === 'off' ? t('off')
        : ''
      const problem = [stopped, missed].filter(Boolean).join(' ')
      const good = [done, charged].filter(Boolean).join(' ')
      if (problem) toast.error([problem, good].filter(Boolean).join(' '))
      else toast.success(good || t('nothing'))
      return result
    },
    [t, toast]
  )
}
