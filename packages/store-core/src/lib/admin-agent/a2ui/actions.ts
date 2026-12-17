// What a Button on a surface may do in the chat. Anything not mapped here is dropped; no action
// writes by itself: it sends a chat message, or decides a change the agent already proposed.

import type { SurfaceOrigin } from './protocol'

export type SurfaceIntent =
  | { type: 'send'; text: string }
  | { type: 'pick'; kind: string; id: string; label: string }
  | { type: 'decide'; decision: 'approve' | 'reject'; actionId: string }

export interface ActionScope {
  origin: SurfaceOrigin
  /** The one proposed change this surface was built to confirm. */
  decides?: string
}

const MAX_MESSAGE = 2000
// The quotation resolver's own control message; a surface may never compose it.
const RESERVED = '__quotation_confirm__'

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const oneLine = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()

function message(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const t = text.trim()
  return t && t.length <= MAX_MESSAGE && !t.includes(RESERVED) ? t : null
}

// What the answerable blocks call themselves in the message (a plain form is just "Form").
const KINDS = new Map([['checklist', 'Checklist'], ['quantities', 'Quantities'], ['date_range', 'Period']])

function formMessage(context: Record<string, unknown>): string | null {
  const units = strings(context.units)
  const lines = (Array.isArray(context.labels) ? context.labels : []).flatMap((label, i) => {
    const value = context[`f${i}`]
    const shown =
      typeof value === 'boolean' ? (value ? 'yes' : 'no') : Array.isArray(value) ? value.join(', ') : String(value ?? '')
    const unit = oneLine(units[i])
    return shown.trim() ? [`- ${oneLine(label)}: ${shown.trim().replace(/\r?\n/g, '\n  ')}${unit ? ` ${unit}` : ''}`] : []
  })
  if (!lines.length) return null
  const kind = KINDS.get(String(context.kind)) ?? 'Form'
  const text = `${kind} "${oneLine(context.intent) || 'Details'}" filled in:\n${lines.join('\n')}`
  return message(text.slice(0, MAX_MESSAGE))
}

export function mapSurfaceAction(action: { name?: unknown; context?: unknown }, scope: ActionScope): SurfaceIntent | null {
  const context = (action.context && typeof action.context === 'object' ? action.context : {}) as Record<string, unknown>
  switch (action.name) {
    case 'send_message': {
      const text = message(context.text)
      return text ? { type: 'send', text } : null
    }
    case 'submit_form': {
      const text = formMessage(context)
      return text ? { type: 'send', text } : null
    }
    case 'pick_option': {
      const ids = strings(context.ids)
      const selected = strings(context.selected)
      const i = selected.length === 1 ? ids.indexOf(selected[0]) : -1
      if (i < 0) return null
      const kind = oneLine(context.kind).slice(0, 40) || 'option'
      const label = oneLine(strings(context.labels)[i]) || ids[i]
      return message(`${kind} ${ids[i]} ${label}`) ? { type: 'pick', kind, id: ids[i], label } : null
    }
    case 'approve_action':
    case 'reject_action': {
      const { actionId } = context
      if (scope.origin !== 'server' || !scope.decides || actionId !== scope.decides) return null
      return { type: 'decide', decision: action.name === 'approve_action' ? 'approve' : 'reject', actionId: scope.decides }
    }
    default:
      return null
  }
}
