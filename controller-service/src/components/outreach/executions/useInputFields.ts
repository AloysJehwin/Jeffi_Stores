'use client'

import { useEffect, useState } from 'react'
import { api } from '@/components/admin/kit/core'
import { EXEC_API, type InputField } from './types'

/** The fields a workflow needs from every subject (GET /executions/inputs); null while loading. */
export function useInputFields(workflowId: string | null) {
  const [state, setState] = useState<{ id: string; fields: InputField[]; listColumns: string[] } | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(null)
  useEffect(() => {
    if (!workflowId) return
    let live = true
    api<{ fields: InputField[]; listColumns?: string[] }>(`${EXEC_API}/inputs?workflowId=${encodeURIComponent(workflowId)}`).then(({ ok, data }) => {
      if (!live) return
      if (ok) setState({ id: workflowId, fields: data.fields, listColumns: data.listColumns ?? [] })
      else setError({ id: workflowId, message: data.error || 'Could not load the fields this workflow needs' })
    })
    return () => {
      live = false
    }
  }, [workflowId])
  const ready = state && state.id === workflowId ? state : null
  return { fields: ready?.fields ?? null, listColumns: ready?.listColumns ?? [], error: error && error.id === workflowId ? error.message : null }
}
