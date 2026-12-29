'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Lightbulb, X } from 'lucide-react'
import { FormButton } from '@/components/admin/kit/form'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { guessArea } from '@controller/lib/owner-support/incidents/similar'
import { INCIDENTS_BASE, type IncidentSuggestion, type SuggestionsResponse } from '@controller/lib/owner-support/incidents/types'
import { agoText, channelText } from '../text'
import type { IncidentDraft } from './IncidentForm'

// Suggestions put away stay away on this device; the messages themselves stay in the inbox.
const HIDDEN = 'incident-suggestions-hidden'
const readHidden = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HIDDEN) ?? '[]')
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

/** Several people lately wrote about the same thing and none of it is in an incident: one click opens one with all of them. */
export default function IncidentSuggestions({ onCreate }: { onCreate: (draft: IncidentDraft) => void }) {
  const t = useTranslations('controller.console')
  const canWrite = useCanWrite('support:write')
  const [items, setItems] = useState<IncidentSuggestion[]>([])
  const [shown, setShown] = useState<string | null>(null)
  const [hidden, setHidden] = useState<string[]>([])
  useEffect(() => setHidden(readHidden()), [])
  const putAway = (key: string) => {
    const next = [...hidden.filter(k => k !== key), key].slice(-200)
    setHidden(next)
    try {
      localStorage.setItem(HIDDEN, JSON.stringify(next))
    } catch {}
  }

  const load = useCallback(async () => {
    const r = await fetch(`${INCIDENTS_BASE}/suggestions`).catch(() => null)
    const d = r?.ok ? ((await r.json().catch(() => null)) as SuggestionsResponse | null) : null
    if (d) setItems(d.suggestions)
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  useLiveRefresh(() => void load())

  const open = items.filter(s => !hidden.includes(s.key))
  if (!open.length) return null
  return (
    <section aria-labelledby="incident-suggestions" className="rounded-xl border border-amber-500/30 bg-amber-500/10">
      <h3 id="incident-suggestions" className="flex items-center gap-2 px-4 pt-3 text-sm font-semibold text-foreground">
        <Lightbulb className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden /> {t('support.incidents.suggest.title')}
      </h3>
      <ul className="divide-y divide-amber-500/20 px-4 pb-1">
        {open.map(s => (
          <li key={s.key} className="py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 basis-56 text-sm text-foreground">
                {t('support.incidents.suggest.line', { count: s.people, words: s.words.join(', ') || '—' })}
              </p>
              <button
                type="button"
                aria-expanded={shown === s.key}
                onClick={() => setShown(v => (v === s.key ? null : s.key))}
                className="inline-flex h-control items-center gap-1 rounded-lg px-2 text-xs text-foreground-secondary hover:bg-amber-500/10"
              >
                {shown === s.key ? t('support.incidents.suggest.hide') : t('support.incidents.suggest.show')}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${shown === s.key ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {canWrite && (
                <FormButton type="button" variant="secondary" onClick={() => onCreate({ area: guessArea(s.words.join(' ')) ?? undefined, reports: s.items.map(i => ({ conversationId: i.conversationId, excerpt: i.text })) })}>
                  {t('support.incidents.suggest.create')}
                </FormButton>
              )}
              <button
                type="button"
                onClick={() => putAway(s.key)}
                aria-label={t('support.incidents.suggest.dismiss')}
                title={t('support.incidents.suggest.dismiss')}
                className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-amber-500/10 hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            {shown === s.key && (
              <ul className="mt-2 space-y-1.5">
                {s.items.map(i => (
                  <li key={i.conversationId} className="rounded-lg bg-surface-elevated px-3 py-2 text-xs">
                    <p className="text-foreground-muted">
                      {i.name ?? t('support.unknownContact')}
                      {i.store ? ` · ${i.store}` : ''} · {channelText(t, i.channel)} · {agoText(t, i.at)}
                    </p>
                    <p dir="auto" className="mt-0.5 line-clamp-3 whitespace-pre-wrap break-words text-foreground">
                      {i.text}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
