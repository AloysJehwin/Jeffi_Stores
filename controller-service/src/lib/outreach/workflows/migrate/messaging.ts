import { edgeKind, type WorkflowEdge, type WorkflowNode } from '../types'
import { edge, switchNode } from './helpers'
import type { PortTarget, Upgrade, Upgraded } from './index'

// Retired types of this family → their service node (WORKFLOW_N8N_NODES.md, Migration). A failed send keeps its `error` exit; the
// old `ok` exit is the new `out`. Where several exits became one (reply buttons, wait for reply) a Switch on the item's `route`
// takes over, so no branch is lost.

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const has = (v: unknown): boolean => v !== undefined && v !== null && v !== ''
/** The listed keys of a config that hold something. */
const given = (c: Record<string, unknown>, keys: string[]): Record<string, unknown> => Object.fromEntries(keys.filter(k => has(c[k])).map(k => [k, c[k]]))
const OUT = { ok: 'out' }
const BUTTON_MAX = 20

/** A node that answers on one exit with `route` set, and a Switch after it with one exit per old exit. */
function routed(node: WorkflowNode, newId: (base: string) => string, config: Record<string, unknown>, exits: Array<[old: string, route: string]>): Upgraded {
  const sw = newId(`${node.id}_route`)
  const cases = [...new Set(exits.map(([, route]) => route))]
  return {
    type: 'whatsapp',
    config,
    ports: Object.fromEntries(exits.map(([old, route]) => [old, { node: sw, port: route }])),
    add: { nodes: [switchNode(sw, node, '{{json.route}}', cases, 'Route on the reply')], edges: [edge(node.id, 'out', sw)] },
  }
}

const whatsappText: Upgrade = n => ({ type: 'whatsapp', config: { operation: 'send_message', messageType: 'text', ...given(n.config, ['to', 'from', 'text']) }, ports: OUT })

const whatsappMedia: Upgrade = n => ({
  type: 'whatsapp',
  config: { operation: 'send_message', messageType: n.config.mediaKind === 'document' ? 'document' : 'image', ...given(n.config, ['to', 'from', 'url', 'caption', 'filename']) },
  ports: OUT,
})

const whatsappTemplate: Upgrade = n => {
  const params = { ...obj(n.config.variables), ...(has(n.config.buttonUrl) ? { button: n.config.buttonUrl } : {}) }
  return {
    type: 'whatsapp',
    config: { operation: 'send_template', ...given(n.config, ['to', 'from', 'template']), ...(Object.keys(params).length ? { params } : {}) },
    ports: OUT,
  }
}

const whatsappButtons: Upgrade = (n, ctx) => {
  const labels = (Array.isArray(n.config.buttons) ? n.config.buttons : []).filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim())
  // The node answers with the label as sent (cut to the button limit), which is what its Switch case must be.
  const exits: Array<[string, string]> = [...labels.map((l): [string, string] => [l, l.slice(0, BUTTON_MAX)]), ['timeout', 'timeout']]
  const config = { operation: 'send_and_wait', ...given(n.config, ['to', 'from', 'buttons', 'timeoutMinutes']), text: n.config.body ?? '' }
  return routed(n, ctx.newId, config, exits)
}

const waitReply: Upgrade = (n, ctx) =>
  routed(n, ctx.newId, { operation: 'wait_reply', ...given(n.config, ['timeoutMinutes']) }, [['reply', 'reply'], ['timeout', 'timeout']])

const smsTemplate: Upgrade = n => ({ type: 'sms', config: { operation: 'send', ...given(n.config, ['to', 'template', 'variables']) }, ports: OUT })

const emailSend: Upgrade = n => ({ type: 'send_email', config: { operation: 'send', ...given(n.config, ['to', 'subject', 'body']) }, ports: OUT })

/** The chat connectors: the same fields under the app's node; their ok exit is the new out. */
const chatApp = (type: string, keys: string[]): Upgrade => n => ({ type, config: { operation: 'send_message', ...given(n.config, keys) }, ports: { ok: 'out' } })

type Step = { type: string; label: string; config: Record<string, unknown> }

/** message.send: its channels, in order, as nodes where each one's error exit leads to the next; every one's ok exit leads on to the old targets. */
const messageSend: Upgrade = (n, ctx) => {
  const c = n.config
  const order = [...new Set(str(c.order || 'whatsapp,sms,email').split(',').map(s => s.trim().toLowerCase()))]
  const steps: Step[] = []
  for (const ch of order) {
    if (ch === 'whatsapp') {
      const variables = obj(c.variables)
      steps.push({
        type: 'whatsapp',
        label: 'WhatsApp',
        config: str(c.waTemplate).trim()
          ? { operation: 'send_template', template: c.waTemplate, ...(Object.keys(variables).length ? { params: variables } : {}), ...given(c, ['to', 'from']) }
          : { operation: 'send_message', messageType: 'text', ...given(c, ['text', 'to', 'from']) },
      })
    } else if (ch === 'sms' && str(c.smsTemplate).trim()) {
      steps.push({ type: 'sms', label: 'SMS', config: { operation: 'send', template: c.smsTemplate, ...given(c, ['variables', 'to']) } })
    } else if (ch === 'email' && str(c.email).trim()) {
      steps.push({ type: 'send_email', label: 'Send Email', config: { operation: 'send', to: c.email, subject: str(c.subject).trim() || 'A message for you', body: c.text ?? '' } })
    }
  }
  if (!steps.length) return null
  const ids = steps.map((s, i) => (i === 0 ? n.id : ctx.newId(`${n.id}_${s.type}`)))
  const last = ids[ids.length - 1]
  const okTargets = ctx.graph.edges.filter(e => e.from === n.id && edgeKind(e) === 'main' && e.fromPort === 'ok').map(e => e.to)
  const nodes: WorkflowNode[] = steps.slice(1).map((s, k) => ({ id: ids[k + 1], type: s.type, label: s.label, config: s.config, position: { x: n.position.x + 220 * (k + 1), y: n.position.y + 160 } }))
  const edges: WorkflowEdge[] = []
  for (let i = 0; i < ids.length - 1; i++) edges.push(edge(ids[i], 'error', ids[i + 1]))
  for (let i = 1; i < ids.length; i++) for (const to of okTargets) edges.push(edge(ids[i], 'out', to))
  // The old error exit now leaves from the last channel tried; the old ok exit is this node's out.
  const ports: Record<string, PortTarget> = { ok: 'out' }
  if (last !== n.id) ports.error = { node: last, port: 'error' }
  return { type: steps[0].type, config: steps[0].config, ports, ...(nodes.length ? { add: { nodes, edges } } : {}) }
}

/** A tool under an agent: the same send, the model filling the values the tool took as arguments. Name and description tell it what to pass. */
const asTool = (n: WorkflowNode, label: string, toolDescription: string, config: Record<string, unknown>): Upgraded => ({
  type: str(config.operation) === 'send' ? 'sms' : 'whatsapp',
  label,
  config: { ...config, toolDescription, ...(n.config.runtime === 'background' ? { runtime: 'background' } : {}), ...(has(n.config.filler) ? { filler: n.config.filler } : {}) },
})

const toolWhatsAppTemplate: Upgrade = n =>
  asTool(
    n,
    'Send WhatsApp template',
    'Send one of the approved WhatsApp messages. For a business lead: details_needed (what we still need for their site), callback (confirms the call back time we booked), trial_ending (their trial is about to end); the button link is added by the system. For a store customer: order/confirmed, order/shipped, order/out-for-delivery, order/delivered, order/payment-failed (about their order) or cart/abandoned (their cart); every detail is filled in by the system. Needs their WhatsApp consent.',
    {
      operation: 'send_template',
      template: "{{= $fromAI('template', 'Which approved message to send, e.g. details_needed or order/shipped', 'string') }}",
      params: { missing: "{{= $fromAI('missing', 'details_needed only: what is still missing, comma separated', 'string', '') }}" },
    }
  )

const toolSendSms: Upgrade = n =>
  asTool(
    n,
    'SMS the customer',
    "Send a store customer an SMS from the store's approved messages: order/confirmed, order/shipped, order/out-for-delivery, order/delivered, order/payment-failed (about their order) or cart/abandoned (their cart). Every detail and link is filled in by the system.",
    { operation: 'send', template: "{{= $fromAI('template', 'Which approved SMS to send, e.g. order/shipped', 'string') }}" }
  )

// link.send, tool.sendLink and tool.sendOwnerLink build the link themselves (a draft preview, a claim token, an owner page) before
// they send it. That belongs to the Showcase and Jeffi Stores nodes: the new WhatsApp template send takes the link as its
// button value from them, so these keep their executors until those nodes exist and the upgrade can wire both.
const KEPT: Upgrade = () => null

export const UPGRADES_MESSAGING: Record<string, Upgrade> = {
  'whatsapp.text': whatsappText,
  'whatsapp.media': whatsappMedia,
  'whatsapp.buttons': whatsappButtons,
  'whatsapp.template': whatsappTemplate,
  'link.send': KEPT,
  'wait.reply': waitReply,
  'sms.template': smsTemplate,
  'email.send': emailSend,
  'message.send': messageSend,
  'slack.message': chatApp('slack', ['webhook', 'text']),
  'discord.message': chatApp('discord', ['webhook', 'text']),
  'teams.message': chatApp('ms_teams', ['webhook', 'title', 'text']),
  'telegram.message': chatApp('telegram', ['botToken', 'chatId', 'text']),
  'tool.sendWhatsAppTemplate': toolWhatsAppTemplate,
  'tool.sendSms': toolSendSms,
  'tool.sendLink': KEPT,
  'tool.sendOwnerLink': KEPT,
}
