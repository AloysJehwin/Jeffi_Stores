import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { WF_API } from '../types'
import type { Sample } from './data'

/** The picked run's data for a workflow (the latest test run when runId is null). Nothing is fetched without a workflow id. */
export function useSample(workflowId: string | undefined, runId: string | null): { sample: Sample | null; loading: boolean; error: string | null } {
  const t = useTranslations('controller.workflows')
  const [state, setState] = useState<{ sample: Sample | null; loading: boolean; error: string | null }>({ sample: null, loading: false, error: null })
  useEffect(() => {
    if (!workflowId) return
    let live = true
    setState(s => ({ ...s, loading: true, error: null }))
    void api<Sample>(`${WF_API}/${workflowId}/sample${runId ? `?runId=${encodeURIComponent(runId)}` : ''}`).then(({ ok, data }) => {
      if (!live) return
      setState(ok ? { sample: { ...data, steps: data.steps ?? [] }, loading: false, error: null } : { sample: null, loading: false, error: data.error ?? t('ndv.readRunFailed') })
    })
    return () => {
      live = false
    }
  }, [workflowId, runId, t])
  return state
}
