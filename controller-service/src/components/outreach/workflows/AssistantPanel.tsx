'use client'

import { useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import type { AssistantDiff } from '@controller/lib/outreach/workflows/assistant-ops'
import type { GraphIssue, GraphValidation, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { nodeLabel } from './graph-utils'
import { WF_API } from './types'

interface Proposal {
  answer: string | null
  summary: string
  rejected: { op: unknown; reason: string }[]
  graph: WorkflowGraph
  validation: GraphValidation
  diff: AssistantDiff
}
interface Turn {
  request: string
  summary: string
}

const show = (v: unknown, empty: string) => {
  if (v === null || v === undefined || v === '') return empty
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > 90 ? `${s.slice(0, 90)}…` : s
}

const hasChanges = (d: AssistantDiff) => !!(d.addedNodes.length || d.removedNodes.length || d.updatedNodes.length || d.addedEdges.length || d.removedEdges.length)

/** Side panel: a plain-language requirement becomes a reviewable set of edits. Applying goes through the editor's undoable edit; nothing is saved here. */
export default function AssistantPanel({ workflowId, graph, selected, disabled, onApply, onClose }: {
  workflowId: string
  graph: WorkflowGraph
  selected?: WorkflowNode | null
  disabled?: boolean
  onApply: (graph: WorkflowGraph) => void
  onClose: () => void
}) {
  const tw = useTranslations('controller.workflows')
  const [scope, setScope] = useState<'node' | 'workflow'>(selected ? 'node' : 'workflow')
  const [text, setText] = useState('')
  const [follow, setFollow] = useState('')
  const [errors, setErrors] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [applied, setApplied] = useState(false)
  const [history, setHistory] = useState<Turn[]>([])
  const [lastRequest, setLastRequest] = useState('')
  // The graph the proposal was made from: applying it over later edits would drop them.
  const [askedOn, setAskedOn] = useState<WorkflowGraph | null>(null)

  const useNode = scope === 'node' && !!selected

  async function ask(request: string) {
    const q = request.trim()
    if (!q || busy) return
    setBusy(true)
    setError(null)
    const base = graph
    const { ok, data } = await api<{ proposal?: Proposal }>(`${WF_API}/${workflowId}/assistant`, {
      method: 'POST',
      json: { request: q, graph: base, ...(useNode ? { selectedNodeId: selected!.id } : {}), ...(history.length ? { history } : {}), ...(errors ? { includeErrors: true } : {}) },
    })
    setBusy(false)
    if (!ok || !data.proposal) return setError(data.error || tw('assistant.askFailed'))
    setProposal(data.proposal)
    setAskedOn(base)
    setApplied(false)
    setLastRequest(q)
    setFollow('')
  }

  function keepTurn(wasApplied: boolean) {
    if (!proposal) return
    const said = proposal.summary || proposal.answer || ''
    setHistory(h => [...h, { request: lastRequest, summary: wasApplied || !hasChanges(proposal.diff) ? said : `(Not applied: repeat these changes if they are still wanted.) ${said}` }].slice(-6))
  }

  const issue = (i: GraphIssue) => {
    const n = graph.nodes.find(x => x.id === i.nodeId) ?? proposal?.graph.nodes.find(x => x.id === i.nodeId)
    return `${n ? nodeLabel(n) : i.nodeId ? i.nodeId : ''}${n || i.nodeId ? ': ' : ''}${i.message}`
  }

  const d = proposal?.diff
  const empty = tw('assistant.empty')
  const changed = !!d && hasChanges(d)
  const stale = !!proposal && !applied && askedOn !== null && askedOn !== graph

  return (
    <div className="space-y-4 break-words" data-testid="assistant-panel">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{tw('assistant.title')}</p>
        <IconButton icon={X} label={tw('assistant.close')} tooltipPosition="left" onClick={onClose} />
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={tw('assistant.scope')}>
        {selected && (
          <FormButton type="button" variant={scope === 'node' ? 'primary' : 'secondary'} onClick={() => setScope('node')} title={tw('assistant.scopeNode', { name: nodeLabel(selected) })} className="max-w-full min-w-0">
            <span className="truncate">{tw('assistant.scopeNode', { name: nodeLabel(selected) })}</span>
          </FormButton>
        )}
        <FormButton type="button" variant={scope === 'workflow' || !selected ? 'primary' : 'secondary'} onClick={() => setScope('workflow')}>{tw('assistant.scopeWorkflow')}</FormButton>
      </div>
      <label className="block space-y-1 text-xs text-foreground-muted">
        <span className="block">{tw('assistant.requestLabel')}</span>
        <textarea
          className="w-full rounded-lg border border-border-default bg-surface-primary p-2 text-sm text-foreground"
          rows={4}
          maxLength={2000}
          disabled={disabled || busy}
          placeholder={tw('assistant.placeholder')}
          value={text}
          onChange={e => setText(e.target.value)}
        />
      </label>
      <div className="flex min-h-8 items-center">
        <Toggle label={tw('assistant.useErrors')} checked={errors} disabled={busy} onChange={setErrors} />
      </div>
      <FormButton type="button" disabled={disabled || busy || !text.trim()} onClick={() => void ask(text)}>
        <Sparkles size={14} aria-hidden /> {busy ? tw('assistant.asking') : tw('assistant.ask')}
      </FormButton>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      {proposal && d && (
        <div className="space-y-3" data-testid="assistant-result">
          {proposal.answer && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-foreground">{tw('assistant.answerTitle')}</p>
              <p className="whitespace-pre-wrap text-sm text-foreground-secondary">{proposal.answer}</p>
            </div>
          )}
          {(changed || proposal.summary) && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-foreground">{tw('assistant.summaryTitle')}</p>
              {proposal.summary && <p className="text-sm text-foreground-secondary">{proposal.summary}</p>}
            </div>
          )}
          {changed && (
            <ul className="space-y-1.5 text-xs text-foreground-secondary" data-testid="assistant-diff">
              {d.addedNodes.map(n => <li key={`a${n.id}`}>{tw('assistant.nodeAdded', { name: n.label })}</li>)}
              {d.removedNodes.map(n => <li key={`r${n.id}`}>{tw('assistant.nodeRemoved', { name: n.label })}</li>)}
              {d.updatedNodes.map(n => (
                <li key={`u${n.id}`}>
                  {tw('assistant.nodeUpdated', { name: n.label })}
                  <ul className="ms-3 mt-0.5 space-y-0.5 text-foreground-muted">
                    {n.fields.map(f => <li key={f.field} className="break-words">{tw('assistant.fieldChange', { field: f.field, before: show(f.before, empty), after: show(f.after, empty) })}</li>)}
                  </ul>
                </li>
              ))}
              {d.addedEdges.map(e => <li key={`ea${e.from}${e.port}${e.to}`}>{tw('assistant.edgeAdded', { from: e.from, port: e.port, to: e.to })}</li>)}
              {d.removedEdges.map(e => <li key={`er${e.from}${e.port}${e.to}`}>{tw('assistant.edgeRemoved', { from: e.from, port: e.port, to: e.to })}</li>)}
            </ul>
          )}
          {!changed && !proposal.answer && <p className="text-sm text-foreground-muted">{tw('assistant.noChanges')}</p>}
          {proposal.rejected.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">{tw('assistant.rejectedTitle')}</p>
              <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
                {proposal.rejected.map((r, i) => <li key={i}>{r.reason}</li>)}
              </ul>
            </div>
          )}
          {changed && proposal.validation.errors.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-red-600 dark:text-red-400">{tw('assistant.errorsTitle')}</p>
              <ul className="space-y-0.5 text-xs text-red-600 dark:text-red-400">
                {proposal.validation.errors.map((e, i) => <li key={i}>{issue(e)}</li>)}
              </ul>
            </div>
          )}
          {changed && proposal.validation.warnings.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">{tw('assistant.warningsTitle')}</p>
              <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
                {proposal.validation.warnings.map((e, i) => <li key={i}>{issue(e)}</li>)}
              </ul>
            </div>
          )}
          {applied ? (
            <p className="text-sm text-foreground-secondary" role="status">{tw('assistant.applied')}</p>
          ) : (
            changed && (
              <div className="space-y-1.5">
              {stale && <p role="status" className="text-xs text-amber-700 dark:text-amber-400">{tw('assistant.stale')}</p>}
              <div className="flex flex-wrap gap-2">
                <FormButton type="button"
                  disabled={disabled || stale}
                  onClick={() => {
                    keepTurn(true)
                    onApply(proposal.graph)
                    setApplied(true)
                  }}
                >
                  {tw('assistant.apply')}
                </FormButton>
                <FormButton type="button" variant="secondary" onClick={() => setProposal(null)}>{tw('assistant.discard')}</FormButton>
              </div>
              </div>
            )
          )}
          <div className="space-y-1.5 border-t border-border-default pt-3">
            <textarea
              aria-label={tw('assistant.followUp')}
              className="w-full rounded-lg border border-border-default bg-surface-primary p-2 text-sm text-foreground"
              rows={2}
              maxLength={2000}
              disabled={disabled || busy}
              placeholder={tw('assistant.followUpPlaceholder')}
              value={follow}
              onChange={e => setFollow(e.target.value)}
            />
            <FormButton type="button"
              variant="secondary"
              disabled={disabled || busy || !follow.trim()}
              onClick={() => {
                if (!applied) keepTurn(false)
                void ask(follow)
              }}
            >
              {tw('assistant.refine')}
            </FormButton>
          </div>
        </div>
      )}
    </div>
  )
}
