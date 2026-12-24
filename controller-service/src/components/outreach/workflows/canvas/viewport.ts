'use client'

import { useCallback, useState } from 'react'
import type { OnMoveEnd, Viewport } from '@xyflow/react'

// Where a canvas was panned and zoomed, per tab. A canvas drawn again (a remount, a reload, coming back to the page)
// opens where the person left it instead of fitting the whole graph again.
const memory = new Map<string, Viewport>()
const storeKey = (key: string) => `flow-view:${key}`

function read(key: string): Viewport | null {
  const hit = memory.get(key)
  if (hit) return hit
  try {
    const v = JSON.parse(sessionStorage.getItem(storeKey(key)) ?? 'null')
    if (v && [v.x, v.y, v.zoom].every(n => typeof n === 'number' && Number.isFinite(n)) && v.zoom > 0) {
      memory.set(key, v)
      return v
    }
  } catch {
    /* storage blocked or bad JSON */
  }
  return null
}

/** ReactFlow props that keep its viewport under `key`: the saved one when there is one, else fit the graph. */
export function useFlowViewport(key: string | undefined) {
  const [initial] = useState(() => (key && typeof window !== 'undefined' ? read(key) : null))
  const onMoveEnd = useCallback<OnMoveEnd>(
    (_e, vp) => {
      if (!key) return
      memory.set(key, vp)
      try {
        sessionStorage.setItem(storeKey(key), JSON.stringify({ x: vp.x, y: vp.y, zoom: vp.zoom }))
      } catch {
        /* storage full or blocked */
      }
    },
    [key]
  )
  return { fitView: !initial, defaultViewport: initial ?? undefined, onMoveEnd }
}
