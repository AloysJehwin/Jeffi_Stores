'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import { EXEC_API } from './types'

interface Loaded {
  id: string
  inputs: WorkflowInput[]
  subject: string | null
  sample: Record<string, unknown>[]
}

/** The inputs a workflow's trigger declares (GET /executions/inputs); `inputs` is null while loading. */
export function useInputFields(workflowId: string | null, opts?: { draft?: boolean }) {
  const ti = useTranslations('controller.workflows.executions.inputs')
  const draft = !!opts?.draft
  const [state, setState] = useState<Loaded | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(null)
  useEffect(() => {
    if (!workflowId) return
    let live = true
    api<{ inputs: WorkflowInput[]; subject?: string | null; sample?: Record<string, unknown>[] }>(`${EXEC_API}/inputs?workflowId=${encodeURIComponent(workflowId)}${draft ? '&draft=1' : ''}`).then(({ ok, data }) => {
      if (!live) return
      if (ok) setState({ id: workflowId, inputs: data.inputs, subject: data.subject ?? null, sample: data.sample ?? [] })
      else setError({ id: workflowId, message: data.error || ti('loadFailed') })
    })
    return () => {
      live = false
    }
  }, [workflowId, draft, ti])
  const ready = state && state.id === workflowId ? state : null
  return { inputs: ready?.inputs ?? null, subject: ready?.subject ?? null, sample: ready?.sample ?? [], loading: !!workflowId && !ready && !(error && error.id === workflowId), error: error && error.id === workflowId ? error.message : null }
}
