'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { EXEC_API } from './types'

export type DndEvidence = 'consent' | 'checked'
export type DndStanding = 'clear' | 'dnd' | 'unknown' | 'test'
type Lookup = { advertises: boolean; numbers: Record<string, DndStanding> }
type Known = Lookup & { workflowId: string }

/**
 * Whether a production start of the workflow places an advertising call, and where each typed number (E.164) stands for
 * it; numbers looked up before stay known. Null while off, still loading, or when the lookup failed (the server still checks).
 */
export function useDndStanding(workflowId: string, phones: string[], on: boolean): Known | null {
  const [known, setKnown] = useState<Known | null>(null)
  const wanted = on && workflowId ? [...new Set(phones)].sort().join(',') : null
  useEffect(() => {
    if (wanted === null) return
    let live = true
    const t = setTimeout(async () => {
      const { ok, data } = await api<Lookup>(`${EXEC_API}/dnd`, { method: 'POST', json: { workflowId, phones: wanted ? wanted.split(',') : [] } })
      if (!live || !ok) return
      setKnown(k => ({ workflowId, advertises: data.advertises, numbers: { ...(k?.workflowId === workflowId ? k.numbers : {}), ...data.numbers } }))
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [workflowId, wanted])
  return on && known?.workflowId === workflowId ? known : null
}

/**
 * Under a typed number the workflow's advertising call cannot reach yet: the line, and the person's tick for how it was
 * cleared (the shop agreed, or they checked it). A number on the DND list only gets its line: no tick clears it.
 */
export default function DndTick({ standing, evidence, onChange, disabled }: { standing?: DndStanding; evidence?: DndEvidence; onChange: (e: DndEvidence | undefined) => void; disabled?: boolean }) {
  const t = useTranslations('controller.workflows.executions.dnd')
  if (standing === 'dnd') return <p className="mt-1 text-xs text-red-600 dark:text-red-400" data-testid="dnd-listed">{t('listed')}</p>
  if (standing !== 'unknown') return null
  return (
    <fieldset className="mt-1.5 min-w-0" data-testid="dnd-tick">
      <legend className="text-xs text-amber-700 dark:text-amber-400">{t('unchecked')}</legend>
      {(['consent', 'checked'] as const).map(e => (
        <label key={e} className="flex min-h-8 items-center gap-2 text-xs text-foreground">
          <input type="checkbox" className="shrink-0" checked={evidence === e} disabled={disabled} onChange={x => onChange(x.target.checked ? e : undefined)} />
          <span className="min-w-0">{t(e)}</span>
        </label>
      ))}
    </fieldset>
  )
}
