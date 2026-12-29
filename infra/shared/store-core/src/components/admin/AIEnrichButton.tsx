'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { RequireAi } from '@/contexts/AdminScopesContext'
import type { AiActionScope } from '@/lib/auth/ai-scope'
import type { EnrichFormat } from '@/lib/ai/enrich-field'
import { invalidateEnrichmentStatus, useEnrichmentEnabled } from './ai/useEnrichmentEnabled'

export const ECOM_ENRICH_ENDPOINT = '/api/ecom/ai/enrich-field'
export const ECOM_SCENARIO_ENDPOINT = '/api/ecom/ai/template-scenario'
export const CONTROLLER_ENRICH_ENDPOINT = '/api/controller/ai/enrich'

/** The controller's enrich route for one area (marketing, templates...); it checks that area's :write scope. */
export const controllerEnrichEndpoint = (area: string) => `${CONTROLLER_ENRICH_ENDPOINT}?area=${area}`

type Placement = 'corner' | 'in-field' | 'above-label' | 'inline'

interface Props {
  fieldLabel: string
  value: string
  onChange: (value: string) => void
  scope: AiActionScope
  context?: string
  multiline?: boolean
  /** What the field holds — the prompt keeps variables and obeys the format's limits. */
  format?: EnrichFormat
  /** Variable names the caller's template fills (built-ins are always known). */
  variables?: string[]
  maxLength?: number
  /** Allow writing from scratch when the field is empty. */
  write?: boolean
  /** Broadcast message: order variables are not available. */
  broadcast?: boolean
  /** Sent exactly as written (a team email, a note): no merge variables whatever the format. */
  literal?: boolean
  /** Admin route by default; the ecom console passes ECOM_ENRICH_ENDPOINT (gated server-side). */
  endpoint?: string
  /** 'corner' (default) wraps children and overlays the sparkle on the field. 'above-label' is the
   *  same visual contract — kept for callers that read better with the semantic name. 'in-field'
   *  renders ONLY the sparkle, absolute-positioned inside a relative parent the caller owns.
   *  'inline' renders as a sibling (for rows that already have buttons). */
  placement?: Placement
  /** 'in-field' positioning override. Default: 'absolute end-2 top-2'. */
  anchorClassName?: string
  /** External busy flag; shows the spinner alongside internal loading. */
  aiBusy?: boolean
  /** Replace the built-in fetch with a caller-owned handler. When set, the sparkle calls this and
   *  skips the enrich endpoint; the caller owns value/onChange side-effects and error surfacing. */
  aiFill?: () => void | Promise<void>
  children?: React.ReactNode // the raw <input> or <textarea>; ignored for 'inline' and 'in-field'
}

export default function AIEnrichButton({
  fieldLabel,
  value,
  onChange,
  scope,
  context,
  multiline,
  format,
  variables,
  maxLength,
  write,
  broadcast,
  literal,
  endpoint = '/api/admin/ai-enrich-field',
  placement = 'corner',
  anchorClassName,
  aiBusy,
  aiFill,
  children,
}: Props) {
  const t = useTranslations('admin.commerce')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [prev, setPrev] = useState<string | null>(null)
  const enabled = useEnrichmentEnabled(endpoint)
  const hidden = !aiFill && enabled !== true

  async function handleEnrich() {
    if (loading || aiBusy) return
    if (aiFill) {
      setLoading(true)
      setError(null)
      try {
        await aiFill()
      } catch {
        setError(t('shared.aiEnrich.callFailed'))
      } finally {
        setLoading(false)
      }
      return
    }
    if (!value.trim() && !write) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fieldLabel, value, context, scope, format, variables, maxLength, write, broadcast, literal }),
      })
      const data = (await res.json()) as { result?: string; error?: string; code?: string }
      if (!res.ok || !data.result) {
        if (res.status === 403 && data.code === 'enrichment_off') invalidateEnrichmentStatus()
        setError(data.error || t('shared.aiEnrich.failed'))
        return
      }
      setPrev(value)
      onChange(data.result)
    } catch {
      setError(t('shared.aiEnrich.networkError'))
    } finally {
      setLoading(false)
    }
  }

  function handleUndo() {
    if (prev !== null) {
      onChange(prev)
      setPrev(null)
      setError(null)
    }
  }

  const busy = loading || aiBusy === true
  const canRun = !busy && (aiFill ? true : !!value.trim() || !!write)
  // The ecom console has no admin scope context and the controller has its own roles: their routes check instead.
  const ownGate = endpoint === ECOM_ENRICH_ENDPOINT || endpoint.startsWith(CONTROLLER_ENRICH_ENDPOINT)
  const gate = (node: React.ReactNode) => (hidden ? null : ownGate ? node : <RequireAi scope={scope}>{node}</RequireAi>)
  const buttons = (
    <>
      {prev !== null && !aiFill && (
        <button
          type="button"
          onClick={handleUndo}
          title={t('shared.aiEnrich.undo')}
          aria-label={t('shared.aiEnrich.undo')}
          className="inline-flex items-center justify-center w-6 h-6 rounded max-md:relative max-md:hit-44 text-amber-500 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-800/40 transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 14L5 10l4-4M5 10h9a5 5 0 010 10H9" />
          </svg>
        </button>
      )}
      <button
        type="button"
        onClick={handleEnrich}
        disabled={!canRun}
        title={value.trim() ? t('shared.aiEnrich.enrich') : t('shared.aiEnrich.write')}
        aria-label={t('shared.aiEnrich.button')}
        className="inline-flex items-center justify-center w-6 h-6 rounded max-md:relative max-md:hit-44 text-violet-500 dark:text-violet-400 hover:bg-violet-100 dark:hover:bg-violet-800/40 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
      >
        {busy ? (
          <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
          </svg>
        ) : (
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"
            />
          </svg>
        )}
      </button>
    </>
  )

  if (placement === 'in-field') {
    const pos = anchorClassName ?? 'absolute end-2 top-2'
    return gate(<div className={`${pos} flex items-center gap-1 max-md:gap-2.5`}>{buttons}</div>)
  }

  if (placement === 'inline') {
    return (
      <>
        {gate(<div className="flex items-center gap-1 max-md:gap-2.5 self-center">{buttons}</div>)}
        {error && <p className="text-[11px] text-red-500 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
      </>
    )
  }

  // 'corner' | 'above-label' — wrap children, overlay the sparkle.
  return (
    <div className="space-y-1">
      <div className={`relative ${multiline ? '' : 'flex items-center'}`}>
        {children}
        {gate(<div className={`${multiline ? 'absolute bottom-2 end-2' : 'absolute end-2'} flex items-center gap-1 max-md:gap-2.5`}>{buttons}</div>)}
      </div>
      {error && <p className="text-[11px] text-red-500 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
    </div>
  )
}
