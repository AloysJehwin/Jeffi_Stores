'use client'

import { useCallback, useRef, useState } from 'react'
import type { ChatMessage, ExecuteMode, ExecuteResponse } from '@controller/lib/outreach/workflows/items/api-types'
import type { RunData } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import { executeItems } from './api'

export interface RunFailure {
  message: string
  description?: string
  nodeId?: string | null
}

/** The editor's items run: runData stays in state (never saved) and feeds the canvas badges and the node view. */
export function useItemsRun(workflowId: string, getGraph: () => WorkflowGraph) {
  const [runData, setRunData] = useState<RunData | null>(null)
  const [last, setLast] = useState<ExecuteResponse | null>(null)
  const [failure, setFailure] = useState<RunFailure | null>(null)
  // The node (or 'workflow') being run.
  const [running, setRunning] = useState<string | null>(null)
  const dataRef = useRef<RunData | null>(null)
  dataRef.current = runData
  const busy = useRef(false)

  /** `chat`: a message for the Chat Trigger `nodeId` (the editor's test chat). */
  const execute = useCallback(async (mode: ExecuteMode, nodeId?: string | null, chat?: ChatMessage | null): Promise<ExecuteResponse | null> => {
    if (busy.current) return null
    busy.current = true
    setRunning(mode === 'workflow' ? 'workflow' : nodeId ?? 'workflow')
    setFailure(null)
    try {
      const r = await executeItems(workflowId, { graph: getGraph(), mode, nodeId: nodeId ?? null, runData: mode === 'step' ? dataRef.current : null, dry: true, ...(chat ? { chat } : {}) })
      if (!r.ok) {
        setFailure({ message: r.error })
        return null
      }
      const res = r.data
      setLast(res)
      setRunData(res.runData)
      if (res.error) setFailure({ message: res.error.message, description: res.error.description, nodeId: res.error.nodeId ?? res.lastNodeId })
      return res
    } finally {
      busy.current = false
      setRunning(null)
    }
  }, [workflowId, getGraph])

  return { runData, setRunData, last, failure, clearFailure: () => setFailure(null), running, execute }
}
