import { SHOPPER_SMS_TEMPLATES, SHOPPER_TEMPLATES } from '../agent/store/template-slugs'
import { triggerNode } from './graph'
import { hasTemplate } from './library/checks'
import { isOwnerEvent } from './node-manifest'
import type { GraphIssue, WorkflowGraph, WorkflowNode } from './types'

// Template steps checked against the chosen template (validate.ts). Browser-safe: the template values come in as `slots`.

/** The values each template takes: WhatsApp keys are its {{n}} (plus `header`, `button`), SMS keys its named variables. */
export interface TemplateSlots {
  whatsapp: Record<string, string[]>
  sms: Record<string, string[]>
}

type Channel = keyof TemplateSlots

const channelOf = (n: WorkflowNode): Channel | null => {
  if (n.type === 'whatsapp') return n.config?.operation === 'send_template' ? 'whatsapp' : null
  if (n.type === 'whatsapp.template') return 'whatsapp'
  return n.type === 'sms' || n.type === 'sms.template' ? 'sms' : null
}

const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !v.trim())
const shown = (key: string) => (key === 'button' ? 'link button' : key === 'header' ? 'header media' : `{{${key}}}`)

export function messageIssues(graph: WorkflowGraph, slots?: TemplateSlots): { errors: GraphIssue[]; warnings: GraphIssue[] } {
  const errors: GraphIssue[] = []
  const warnings: GraphIssue[] = []
  const trigger = triggerNode(graph)
  const storeEvent = trigger?.type === 'trigger.event' && !isOwnerEvent(trigger.config?.event)
  for (const n of graph.nodes) {
    const channel = channelOf(n)
    const slug = typeof n.config?.template === 'string' ? n.config.template.trim() : ''
    // A blank template is the field's own "required"; an expression is checked when it renders.
    if (!channel || n.disabled || !slug || hasTemplate(slug)) continue
    const to = typeof n.config.to === 'string' ? n.config.to.trim() : ''
    // A store event's run reaches a store customer, who only gets the store's own messages; the store fills those.
    if (storeEvent && (!to || /^\{\{\s*input\.phone\s*\}\}$/.test(to))) {
      const own: readonly string[] = channel === 'whatsapp' ? SHOPPER_TEMPLATES : SHOPPER_SMS_TEMPLATES
      if (!own.includes(slug)) errors.push({ nodeId: n.id, field: 'template', message: 'A store customer only gets the store’s order and cart messages; pick one of those' })
      continue
    }
    const known = slots?.[channel]
    if (!known || !Object.keys(known).length) continue
    const keys = known[slug]
    if (!keys) {
      warnings.push({ nodeId: n.id, field: 'template', message: `${slug} is not in the template library, so it may not send` })
      continue
    }
    const field = channel === 'whatsapp' && n.type === 'whatsapp' ? 'params' : 'variables'
    const values = (n.config[field] && typeof n.config[field] === 'object' ? n.config[field] : {}) as Record<string, unknown>
    const missing = keys.filter(k => blank(values[k]))
    if (missing.length) errors.push({ nodeId: n.id, field, message: `Fill the template’s ${missing.map(shown).join(', ')}` })
  }
  return { errors, warnings }
}
