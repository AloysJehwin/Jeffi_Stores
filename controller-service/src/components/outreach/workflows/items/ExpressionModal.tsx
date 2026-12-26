'use client'

import { useEffect, useMemo, useRef } from 'react'
import { X } from 'lucide-react'
import { btnPrimary } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { nodeLabel } from '../graph-utils'
import { useItemsCtx } from './context'
import ExprEditor from './ExprEditor'
import ResultLine, { useExpressionPreview } from './ExpressionPreview'
import { IT } from './text'

const VARIABLES: { name: string; insert: string; help: string }[] = [
  { name: '$json', insert: '{{ $json }}', help: 'The current item\'s fields' },
  { name: '$input', insert: '{{ $input.all() }}', help: 'All items that reached this node' },
  { name: '$now', insert: '{{ $now }}', help: 'The current date and time' },
  { name: '$today', insert: '{{ $today }}', help: 'Today at midnight' },
  { name: '$vars', insert: '{{ $vars. }}', help: 'Workflow variables' },
  { name: '$execution', insert: '{{ $execution.id }}', help: 'The running execution' },
  { name: '$workflow', insert: '{{ $workflow.name }}', help: 'This workflow' },
  { name: '$itemIndex', insert: '{{ $itemIndex }}', help: 'The index of the current item' },
  { name: 'DateTime', insert: '{{ DateTime.now().toISODate() }}', help: 'Date and time helpers' },
]

/** A bigger expression editor with the live result and the variables to insert. */
export default function ExpressionModal({ label, text, onChange, onClose }: { label: string; text: string; onChange: (text: string) => void; onClose: () => void }) {
  const ctx = useItemsCtx()
  const ref = useRef<HTMLTextAreaElement>(null)
  const preview = useExpressionPreview(`=${text}`)
  const nodes = useMemo(() => (ctx?.graph.nodes ?? []).filter(n => n.id !== ctx?.nodeId), [ctx?.graph, ctx?.nodeId])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    ref.current?.focus()
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const insert = (token: string) => {
    const el = ref.current
    const at = el ? el.selectionStart : text.length
    const end = el ? el.selectionEnd : at
    onChange(`${text.slice(0, at)}${token}${text.slice(end)}`)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(at + token.length, at + token.length)
    })
  }
  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-6" role="dialog" aria-modal="true" aria-label={IT.exprEditor} data-testid="expression-modal">
      <div className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-border-default px-4 py-2">
          <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{`${IT.exprEditor}: ${label}`}</h3>
          <IconButton icon={X} label={IT.close} onClick={onClose} />
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[14rem_minmax(0,1fr)]">
          <div className="overflow-auto border-e border-border-default p-3">
            <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{IT.variables}</h4>
            <ul className="space-y-0.5">
              {VARIABLES.map(v => (
                <li key={v.name}>
                  <button type="button" title={v.help} className="block w-full rounded px-1.5 py-1 max-md:min-h-control text-start hover:bg-surface-secondary" onClick={() => insert(v.insert)}>
                    <span className="font-mono text-xs text-foreground">{v.name}</span>
                    <span className="block truncate text-[10px] text-foreground-muted">{v.help}</span>
                  </button>
                </li>
              ))}
              {nodes.map(n => {
                const name = nodeLabel(n)
                return (
                  <li key={n.id}>
                    <button type="button" className="block w-full rounded px-1.5 py-1 max-md:min-h-control text-start hover:bg-surface-secondary" onClick={() => insert(`{{ $('${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}').item.json }}`)}>
                      <span className="block truncate font-mono text-xs text-foreground">{`$('${name}')`}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
          <div className="min-w-0 space-y-3 overflow-auto p-4">
            <ExprEditor ref={ref} value={text} onChange={onChange} label={label} minRows={8} />
            <ResultLine preview={preview} big />
          </div>
        </div>
        <div className="flex justify-end border-t border-border-default px-4 py-2">
          <button type="button" className={btnPrimary} onClick={onClose}>{IT.done}</button>
        </div>
      </div>
    </div>
  )
}
