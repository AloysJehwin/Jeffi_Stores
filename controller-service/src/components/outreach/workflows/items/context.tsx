'use client'

import { createContext, useContext, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { RunData } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import { inputView } from './run-model'

/** The expression field that was focused last: a click on a field in the input panel inserts into it. */
export interface InsertTarget {
  insert: (token: string) => void
}

/** Present only in items workflows: it is what tells a parameter to use `=` expressions and the live result preview. */
export interface ItemsCtxValue {
  workflowId: string
  graph: WorkflowGraph
  nodeId: string
  runData: RunData | null
  /** The item the preview evaluates for. */
  itemIndex: number
  setItemIndex: (i: number) => void
  /** How many items reach the node (the stepper's length). */
  inputCount: number
  target: MutableRefObject<InsertTarget | null>
}

export const ItemsCtx = createContext<ItemsCtxValue | null>(null)
export const useItemsCtx = () => useContext(ItemsCtx)

export function ItemsProvider({ workflowId, graph, nodeId, runData, inputCount, target, children }: {
  workflowId: string
  graph: WorkflowGraph
  nodeId: string
  runData: RunData | null
  /** Given when the panel knows it (the picked parent and run); else read from the default parent. */
  inputCount?: number
  target?: MutableRefObject<InsertTarget | null>
  children: ReactNode
}) {
  const [picked, setPicked] = useState(0)
  const own = useRef<InsertTarget | null>(null)
  const count = inputCount ?? inputView(graph, runData, nodeId).items.length
  const itemIndex = Math.min(picked, Math.max(0, count - 1))
  const value = useMemo<ItemsCtxValue>(() => ({ workflowId, graph, nodeId, runData, itemIndex, setItemIndex: setPicked, inputCount: count, target: target ?? own }), [workflowId, graph, nodeId, runData, itemIndex, count, target])
  return <ItemsCtx.Provider value={value}>{children}</ItemsCtx.Provider>
}
