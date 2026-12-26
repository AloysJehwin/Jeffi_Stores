'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ExpressionResponse } from '@controller/lib/outreach/workflows/items/api-types'
import { Sk } from '@/components/admin/kit/skeleton'
import { useItemsCtx } from './context'
import { evaluateItems } from './api'
import { IT } from './text'

export type Preview = ExpressionResponse | { loading: true } | null

const DEBOUNCE_MS = 300

/** The result of a '=…' expression against the node's input item, 300 ms after the last change. Null for text without {{ }}. */
export function useExpressionPreview(expression: string | null): Preview {
  const ctx = useItemsCtx()
  const [preview, setPreview] = useState<Preview>(null)
  const live = !!ctx && !!expression && expression.includes('{{')
  const { workflowId, graph, nodeId, runData, itemIndex } = ctx ?? { workflowId: '', graph: null, nodeId: '', runData: null, itemIndex: 0 }
  useEffect(() => {
    if (!live || !graph) {
      setPreview(null)
      return
    }
    let current = true
    const timer = setTimeout(async () => {
      setPreview(p => p ?? { loading: true })
      const r = await evaluateItems(workflowId, { graph, nodeId, expression: expression!, itemIndex, runData })
      if (current) setPreview(r)
    }, DEBOUNCE_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [live, workflowId, graph, nodeId, itemIndex, runData, expression])
  return live ? preview : null
}

const shown = (v: unknown): string => {
  if (v === undefined) return IT.resultNothing
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > 300 ? `${s.slice(0, 299)}…` : s
}

/** "Result" under an expression: the value and its type, or the error in red; with several input items a stepper picks the item. */
export default function ResultLine({ preview, big }: { preview: Preview; big?: boolean }) {
  const ctx = useItemsCtx()
  if (!preview) return null
  const stepper = ctx && ctx.inputCount > 1 && (
    <span className="ms-auto inline-flex items-center gap-0.5 text-foreground-muted">
      <button type="button" aria-label={IT.prevItem} disabled={ctx.itemIndex <= 0} className="rounded p-0.5 hover:bg-surface-secondary disabled:opacity-40" onClick={() => ctx.setItemIndex(ctx.itemIndex - 1)}>
        <ChevronLeft size={12} aria-hidden />
      </button>
      <span className="tabular-nums">{`${IT.item} ${ctx.itemIndex}`}</span>
      <button type="button" aria-label={IT.nextItem} disabled={ctx.itemIndex >= ctx.inputCount - 1} className="rounded p-0.5 hover:bg-surface-secondary disabled:opacity-40" onClick={() => ctx.setItemIndex(ctx.itemIndex + 1)}>
        <ChevronRight size={12} aria-hidden />
      </button>
    </span>
  )
  return (
    <div className="space-y-0.5 text-[11px]" data-testid="items-result">
      <div className="flex items-center gap-1.5 text-foreground-muted">
        <span className="font-medium">{IT.result}</span>
        {'ok' in preview && preview.ok && <span className="rounded bg-surface-secondary px-1 text-[10px]">{preview.type}</span>}
        {stepper}
      </div>
      {'loading' in preview ? (
        <div role="status" aria-busy="true" className="py-0.5">
          <span className="sr-only">{IT.evaluating}</span>
          <Sk className="h-3 w-2/3" />
        </div>
      ) : preview.ok ? (
        <p data-testid="expr-preview" className={`break-words font-mono text-foreground-secondary ${big ? 'max-h-48 overflow-auto whitespace-pre-wrap' : ''}`}>{big ? (typeof preview.value === 'string' ? preview.value : JSON.stringify(preview.value, null, 2) ?? IT.resultNothing) : shown(preview.value)}</p>
      ) : (
        <p role="alert" data-testid="expr-error" className="break-words text-red-600 dark:text-red-400">{preview.error}</p>
      )}
    </div>
  )
}
