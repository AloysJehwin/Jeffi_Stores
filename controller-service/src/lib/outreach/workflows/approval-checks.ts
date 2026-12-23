import { NON_UTILITY_WA_SLUGS } from '@jeffi/api-contracts/src/wa-utility'
import { AUDIENCE_LABEL, type SenderAudience } from '@/lib/messaging/audiences'
import { triggerNode } from './graph'
import { hasTemplate } from './library/checks'
import { isStoreEventTrigger } from './node-manifest'
import type { GraphIssue, WorkflowGraph, WorkflowNode } from './types'

// WhatsApp template steps checked the way messaging-service sends them (send.ts): a workflow send takes utility templates
// only, then needs the copy approved on the provider of the number it goes out from. Browser-safe: the numbers and the
// approvals come in from the options route (wa-approvals.ts).

export type WaProvider = 'twilio' | 'aws' | 'meta'

/** A sending number: whose row it is (ecom may borrow the customer row), null for the platform's default number. */
export interface WaNumber {
  audience: string | null
  provider: WaProvider
  last4: string | null
}

export interface WaApprovals {
  /** team only while a Team WhatsApp number is active: leads get it then, else the customer number. */
  numbers: { customer: WaNumber; ecom: WaNumber; team?: WaNumber }
  /** By slug, its current copy: approved (has a ref) on each provider, its Meta category, and Meta's own for a Meta number. */
  templates: Record<string, { twilio: boolean; aws: boolean; meta: boolean; category: string | null; metaCategory?: string | null }>
}

const LINKS: Record<string, string> = { preview: 'outreach/preview_ready', live: 'outreach/site_live', claim: 'outreach/claim' }
const PROVIDER_LABEL: Record<WaProvider, string> = { twilio: 'Twilio', aws: 'AWS', meta: 'Meta' }

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
// An expression ($fromAI included) may pick any of the three.
const linkSlugs = (v: unknown) => (hasTemplate(v) ? Object.values(LINKS) : [LINKS[str(v) || 'preview']].filter(Boolean))

/** The templates a node sends on WhatsApp, the field that picks them, and whether it is a generic send (with "Send from"). */
function sendsOf(n: WorkflowNode): { slugs: string[]; field?: string; generic?: boolean } | null {
  const c = n.config ?? {}
  if ((n.type === 'whatsapp' && c.operation === 'send_template') || n.type === 'whatsapp.template') return { slugs: [str(c.template)], field: 'template', generic: true }
  if (n.type === 'message.send') return (str(c.order) || 'whatsapp').split(',').includes('whatsapp') ? { slugs: [str(c.waTemplate)], field: 'waTemplate', generic: true } : null
  if (n.type === 'link.send') return { slugs: linkSlugs(c.link), field: 'link' }
  if (n.type === 'showcase.publish') return { slugs: [LINKS.live, LINKS.claim] }
  if (n.type !== 'showcase' || (c.resource ?? 'site') !== 'site') return null
  const op = c.operation ?? 'create'
  if (op === 'send_link') return { slugs: linkSlugs(c.link), field: 'link' }
  if (op === 'publish') return { slugs: [LINKS.live, LINKS.claim] }
  const options = c.options && typeof c.options === 'object' ? (c.options as Record<string, unknown>) : {}
  return op === 'create' && options.sendPreviewLink === true ? { slugs: [LINKS.preview], field: 'options' } : null
}

interface Target {
  number: WaNumber
  to?: string
}

/** The numbers a send may go out from (senderFor in whatsapp.ts): "Send from", else a lead's and, for a generic send, a store owner's. */
function targetsOf(a: WaApprovals, from: unknown, generic: boolean): Target[] {
  const lead = a.numbers.team ?? a.numbers.customer
  const all: Target[] = !generic ? [{ number: lead }]
    : from === 'platform' ? [{ number: a.numbers.ecom }]
    : from === 'store' ? [{ number: a.numbers.customer }]
    : [{ number: lead, to: 'leads' }, { number: a.numbers.ecom, to: 'store owners' }]
  const one = new Map<string, Target>()
  for (const t of all) {
    const key = `${t.number.provider}|${t.number.audience}|${t.number.last4}`
    one.set(key, one.has(key) ? { number: t.number } : t)
  }
  return [...one.values()]
}

const named = ({ number: n, to }: Target) =>
  `${n.audience ? `the ${AUDIENCE_LABEL[n.audience as SenderAudience] ?? n.audience} number` : 'the platform’s default number'}${n.last4 ? ` …${n.last4}` : ''}${to ? ` (${to})` : ''}`
const either = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}` : xs[0])
const add = <K>(m: Map<K, string[]>, k: K, v: string) => m.set(k, [...(m.get(k) ?? []), v])

export function approvalWarnings(graph: WorkflowGraph, approvals?: WaApprovals): GraphIssue[] {
  if (!approvals) return []
  const out: GraphIssue[] = []
  const storeEvent = isStoreEventTrigger(triggerNode(graph))
  for (const n of graph.nodes) {
    const send = n.disabled ? null : sendsOf(n)
    if (!send) continue
    const to = str(n.config?.to)
    // A store event's run reaches a store customer from the store's own numbers (message-checks.ts).
    if (send.generic && storeEvent && (!to || /^\{\{\s*input\.phone\s*\}\}$/.test(to))) continue
    const targets = targetsOf(approvals, n.config?.from, !!send.generic)
    const at = { nodeId: n.id, ...(send.field ? { field: send.field } : {}) }
    for (const raw of send.slugs) {
      if (!raw || hasTemplate(raw)) continue
      // A bare name the outreach tool fills (details_needed, callback, trial_ending) goes out as outreach/<name>.
      const slug = !raw.includes('/') && approvals.templates[`outreach/${raw}`] ? `outreach/${raw}` : raw
      const t = approvals.templates[slug]
      // Unknown: message-checks warns. Listed marketing ones: library/checks errors.
      if (!t || NON_UTILITY_WA_SLUGS.includes(slug)) continue
      const notUtility = new Map<string, string[]>()
      const unapproved = new Map<WaProvider, string[]>()
      for (const target of targets) {
        const p = target.number.provider
        const category = (p === 'meta' ? t.metaCategory ?? t.category : t.category)?.toUpperCase()
        // send.ts checks the category first, then the ref.
        if (category && category !== 'UTILITY') add(notUtility, category, named(target))
        else if (!t[p]) add(unapproved, p, named(target))
      }
      for (const [category, who] of notUtility) out.push({ ...at, message: `${slug} is filed as ${category} at Meta for ${either(who)}; workflows send utility templates only, so it fails (not_utility)` })
      for (const [p, who] of unapproved) out.push({ ...at, message: `${slug} is not approved on ${PROVIDER_LABEL[p]} for ${either(who)}, so it fails (template_not_approved)` })
    }
  }
  return out
}
