import type { WorkflowNode } from '../types'
import { edge, switchNode, type PortTarget, type Upgrade, type UpgradeContext, type Upgraded } from './index'

// Retired types of our apps → their service node (WORKFLOW_N8N_NODES.md, Migration): showcase.* and link.send → Showcase, contact.* and list.add →
// Contacts, store.* and support.ticket → Jeffi Stores, notify.staff and human.* → Team, and the agent tools of those apps (tool.<name>)
// → the same nodes hung under the agent, the arguments the model filled now $fromAI(). An old exit that carried a data decision
// (found, approved, reachable) becomes the node's one exit plus a Switch on the item, only when something hangs on it. Old failed and
// error exits move to the error exit. Pure and browser-safe; never reads or writes anything of a tenant.

type Cfg = Record<string, unknown>

const cfgOf = (n: WorkflowNode): Cfg => (n.config && typeof n.config === 'object' && !Array.isArray(n.config) ? n.config : {})

/** The listed keys the old config actually has: a key it left out keeps the new node's default, which equals the old one. */
const take = (c: Cfg, keys: readonly string[]): Cfg => Object.fromEntries(keys.filter(k => c[k] !== undefined).map(k => [k, c[k]]))

const lit = (s: string): string => `'${s.replace(/['\\]/g, '')}'`

/** `{{= $fromAI(key, description, type, fallback) }}`: the model fills it; with a fallback it may leave it out. */
function ai(key: string, description: string, type: 'string' | 'number' | 'boolean' = 'string', fallback?: string | number | boolean): string {
  const dflt = fallback === undefined ? '' : `, ${typeof fallback === 'string' ? lit(fallback) : String(fallback)}`
  return `{{= $fromAI(${lit(key)}, ${lit(description)}, ${lit(type)}${dflt}) }}`
}

/** Whether any old exit in `ports` leads somewhere. */
const wired = (n: WorkflowNode, ctx: UpgradeContext, ports: readonly string[]): boolean =>
  ctx.graph.edges.some(e => e.from === n.id && (e.kind ?? 'main') === 'main' && ports.includes(e.fromPort))

/** Several old exits that said something about the data become one `out` and a Switch on `value`; nothing is added when no exit leads anywhere. */
function branch(n: WorkflowNode, ctx: UpgradeContext, value: string, label: string, cases: Record<string, string>): Pick<Upgraded, 'ports' | 'add'> {
  if (!wired(n, ctx, Object.keys(cases))) return {}
  const id = ctx.newId(`${n.id}_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`)
  const ports: Record<string, PortTarget> = {}
  for (const [oldPort, c] of Object.entries(cases)) ports[oldPort] = { node: id, port: c }
  return { ports, add: { nodes: [switchNode(id, n, value, [...new Set(Object.values(cases))], label)], edges: [edge(n.id, 'out', id)] } }
}

/** Success exit → out, failure exit → the error exit. */
const okFail = (ok: string, fail?: string): Record<string, PortTarget> => ({ [ok]: 'out', ...(fail ? { [fail]: 'error' } : {}) })

const svc = (type: string, config: Cfg, rest: Omit<Upgraded, 'type' | 'config'> = {}): Upgraded => ({ type, config, ...rest })

// ---- Showcase ----

const FACTS = ['businessName', 'whatTheyDo', 'city', 'address', 'hours', 'highlights', 'language'] as const

const showcase = (config: Cfg, ports?: Record<string, PortTarget>): Upgraded => svc('showcase', config, ports ? { ports } : {})

const SHOWCASE: Record<string, Upgrade> = {
  'showcase.build': n => {
    const c = cfgOf(n)
    return showcase({ resource: 'site', operation: 'create', ...take(c, FACTS), options: { waitForDesign: true, ...take(c, ['timeoutMinutes']) } }, okFail('ready', 'failed'))
  },
  'showcase.facts': n =>
    showcase({ resource: 'site', operation: 'create', ...take(cfgOf(n), FACTS), options: { writeCopy: false, findPictures: false, startDesign: false } }, okFail('ok', 'failed')),
  'showcase.copy': n => showcase({ resource: 'advanced', operation: 'copy', ...take(cfgOf(n), ['whatTheyDo', 'language']) }, okFail('ok', 'failed')),
  'showcase.pictures': () => showcase({ resource: 'advanced', operation: 'pictures' }, okFail('ok', 'failed')),
  'showcase.compose': n => showcase({ resource: 'advanced', operation: 'compose', ...take(cfgOf(n), ['style', 'timeoutMinutes']) }, okFail('ok', 'failed')),
  'showcase.qa': () => showcase({ resource: 'advanced', operation: 'qa' }, okFail('ok', 'failed')),
  'showcase.preview': n => showcase({ resource: 'advanced', operation: 'preview', ...take(cfgOf(n), ['businessName', 'language']) }, okFail('ok')),
  'showcase.change': n => showcase({ resource: 'site', operation: 'update', ...take(cfgOf(n), ['instruction']) }, okFail('done', 'failed')),
  'showcase.publish': () => showcase({ resource: 'site', operation: 'publish' }, okFail('ok')),
  // Messaging's old "Send site link" (manifest in messages.ts): the Showcase link on WhatsApp is now a Showcase operation. A node that
  // sent to another number keeps its type: the Showcase node always speaks to the contact of the run.
  'link.send': n => {
    const c = cfgOf(n)
    if (typeof c.to === 'string' && c.to.trim() !== '') return null
    return showcase({ resource: 'site', operation: 'send_link', ...take(c, ['link']) }, okFail('ok'))
  },
}

// ---- Contacts ----

const contacts = (config: Cfg, rest: Omit<Upgraded, 'type' | 'config'> = {}): Upgraded => svc('contacts', config, rest)

/** contact.update's free "fields" args: the keys the old executor knew, under the new field names. */
const UPDATE_KEYS: Record<string, string> = { name: 'ownerName', owner_name: 'ownerName', language: 'language', category: 'category', city: 'city', note: 'note' }

const CONTACTS: Record<string, Upgrade> = {
  'contact.tag': n => contacts({ operation: 'tag', ...take(cfgOf(n), ['tags', 'mode']) }, { ports: okFail('ok') }),
  'contact.note': n => contacts({ operation: 'add_note', ...take(cfgOf(n), ['text']) }, { ports: okFail('ok') }),
  'contact.update': n => {
    const fields = cfgOf(n).fields
    const set: Cfg = {}
    if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
      for (const [k, v] of Object.entries(fields as Cfg)) {
        const key = UPDATE_KEYS[k.trim().toLowerCase()]
        if (key && v !== undefined) set[key] = v
      }
    }
    return contacts({ operation: 'update', ...set }, { ports: okFail('ok') })
  },
  'contact.handoff': n => contacts({ operation: 'hand_off', ...take(cfgOf(n), ['reason']) }),
  'contact.optout': () => contacts({ operation: 'opt_out' }),
  'contact.consent': (n, ctx) =>
    contacts({ operation: 'record_consent', ...take(cfgOf(n), ['consent', 'wording', 'source', 'proof', 'to']) }, branch(n, ctx, '{{= $json.decision }}', 'Consent', { yes: 'yes', no: 'no', blocked: 'blocked' })),
  'contact.check': (n, ctx) =>
    contacts({ operation: 'check_reachable', ...take(cfgOf(n), ['to', 'channel']) }, branch(n, ctx, '{{= $json.reachable }}', 'Reachable', { ok: 'true', blocked: 'false' })),
  'list.add': n => contacts({ operation: 'add_to_list', ...take(cfgOf(n), ['listId']) }, { ports: okFail('ok') }),
}

// ---- Jeffi Stores ----

const stores = (resource: string, operation: string, extra: Cfg = {}, rest: Omit<Upgraded, 'type' | 'config'> = {}): Upgraded => svc('jeffi_stores', { resource, operation, ...extra }, rest)

/** The old default of a field that read the run's last reply, kept for a node that left it out. */
const LAST_REPLY = '{{nodes.last_reply.text}}'

/** A node that saved its output under a name keeps its old type: the new node has no such setting, and later steps read the name. */
const named = (c: Cfg): boolean => typeof c.name === 'string' && c.name.trim() !== ''

const STORES: Record<string, Upgrade> = {
  'store.order': (n, ctx) => stores('order', 'get', take(cfgOf(n), ['order']), branch(n, ctx, '{{= $json.found }}', 'Order found', { found: 'true', not_found: 'false' })),
  'store.payment_link': () => stores('payment_link', 'create', {}, { ports: okFail('ok') }),
  'store.review_request': n => stores('review', 'request', take(cfgOf(n), ['product']), { ports: okFail('ok') }),
  'store.track_shipment': n => (named(cfgOf(n)) ? null : stores('order', 'track', take(cfgOf(n), ['order']), { ports: okFail('ok') })),
  'store.product_search': (n, ctx) => {
    const c = cfgOf(n)
    if (named(c)) return null
    return stores('product', 'search', { query: c.query ?? LAST_REPLY, ...take(c, ['limit']) }, branch(n, ctx, '{{= $json.found }}', 'Found', { found: 'true', none: 'false' }))
  },
  'store.product_link': n => stores('product', 'send_link', take(cfgOf(n), ['product']), { ports: okFail('ok') }),
  'store.checkout_link': () => stores('checkout', 'send_link', {}, { ports: okFail('ok') }),
  'store.cod_confirm': n => stores('order', 'confirm_cod', take(cfgOf(n), ['confirmed', 'note']), { ports: okFail('ok') }),
  'support.ticket': n => {
    const c = cfgOf(n)
    return stores('support_ticket', 'create', { summary: c.summary ?? LAST_REPLY, ...take(c, ['priority']) }, { ports: okFail('ok') })
  },
}

// ---- Team ----

const team = (config: Cfg, rest: Omit<Upgraded, 'type' | 'config'> = {}): Upgraded => svc('team', config, rest)

const TEAM: Record<string, Upgrade> = {
  'notify.staff': n => team({ operation: 'notify_staff', ...take(cfgOf(n), ['title', 'message', 'severity']) }, { ports: okFail('ok') }),
  'human.task': (n, ctx) =>
    team(
      { operation: 'create_task', waitUntilDone: true, ...take(cfgOf(n), ['title', 'details', 'assignee', 'timeoutMinutes']) },
      branch(n, ctx, '{{= $json.decision }}', 'Task result', { done: 'done', timeout: 'timeout' }),
    ),
  'human.approval': (n, ctx) =>
    team(
      { operation: 'send_for_approval', ...take(cfgOf(n), ['title', 'details', 'approvals', 'timeoutMinutes']) },
      branch(n, ctx, '{{= $json.decision }}', 'Decision', { approved: 'approved', rejected: 'rejected', timeout: 'timeout' }),
    ),
}

// ---- The agent's tools (tool.<name>) ----
// The node keeps its id and its tool edge to the agent; it becomes the matching operation with the arguments the model used to fill.
// The old name stays the tool's name, so an agent's instructions that mention it still read true.

/** How the tool runs on a live call and what it says meanwhile carry over; its time limit is a node setting now. */
const carry = (c: Cfg): Cfg => ({ ...take(c, ['runtime']), ...(typeof c.filler === 'string' && c.filler ? { filler: c.filler } : {}) })

const tool =
  (name: string, type: string, config: Cfg): Upgrade =>
  n =>
    svc(type, { ...config, toolName: name, ...carry(cfgOf(n)) })

const LANGUAGE_HINT = 'Language code: en, hi, ta, te, kn, ml, mr, bn or gu'
const PRIORITY_HINT = 'low, medium, high or urgent'

const siteDetails = (): Cfg => ({
  businessName: ai('business_name', 'The name of their business', 'string', ''),
  whatTheyDo: ai('what_they_do', 'What the business does or sells', 'string', ''),
  audience: ai('audience', 'Who their customers are', 'string', ''),
  highlights: ai('highlights', 'Up to 6 things they want to stand out, one per line', 'string', ''),
  phone: ai('phone', 'A phone number to show on the site', 'string', ''),
  email: ai('email', 'An email address to show on the site', 'string', ''),
  whatsapp: ai('whatsapp', 'A WhatsApp number to show on the site', 'string', ''),
  useCalledNumber: ai('use_called_number', 'True to show the number we called', 'boolean', false),
  hours: ai('hours', 'Opening hours', 'string', ''),
  address: ai('address', 'The business address', 'string', ''),
  style: ai('style', 'A look they like', 'string', ''),
  yearsRunning: ai('years_running', 'How many years the business has run, when they say or correct it', 'number', 0),
})

const TOOLS: Record<string, Upgrade> = {
  // Showcase
  startPreview: tool('startPreview', 'showcase', {
    resource: 'site',
    operation: 'create',
    businessName: ai('business_name', 'The name of their business', 'string'),
    options: { writeCopy: false, findPictures: false, startDesign: false, sendPreviewLink: true },
  }),
  publishSite: tool('publishSite', 'showcase', { resource: 'site', operation: 'publish' }),
  sendLink: tool('sendLink', 'showcase', {
    resource: 'site',
    operation: 'send_link',
    link: ai('kind', 'Which link to send: preview, live or claim'),
    resend: ai('resend', 'true only when they say they cannot find the preview they were sent', 'boolean', false),
  }),
  getSiteStatus: tool('getSiteStatus', 'showcase', { resource: 'site', operation: 'get' }),
  requestChange: tool('requestChange', 'showcase', { resource: 'site', operation: 'update', instruction: ai('instruction', 'Only the change, as an order to the site, in English; never a remark about how the call went') }),
  // Contacts
  getLead: tool('getLead', 'contacts', { operation: 'get' }),
  updateLead: tool('updateLead', 'contacts', {
    operation: 'update',
    ownerName: ai('owner_name', 'The owner name as they said it', 'string', ''),
    language: ai('language', LANGUAGE_HINT, 'string', ''),
    category: ai('category', 'What kind of business it is', 'string', ''),
    city: ai('city', 'The city', 'string', ''),
    note: ai('note', 'A short note worth keeping', 'string', ''),
  }),
  addDetails: tool('addDetails', 'contacts', {
    operation: 'update',
    ownerName: ai('owner_name', 'The owner name as they said it', 'string', ''),
    city: ai('city', 'The city', 'string', ''),
    language: ai('language', LANGUAGE_HINT, 'string', ''),
    siteDetails: siteDetails(),
  }),
  setAccountEmail: tool('setAccountEmail', 'contacts', { operation: 'update', accountEmail: ai('email', 'The email address they want their account under') }),
  recordConsent: tool('recordConsent', 'contacts', {
    operation: 'record_consent',
    consent: ai('whatsapp', 'True only if they clearly agreed to WhatsApp messages on this number', 'boolean'),
    wording: 'Agreed to WhatsApp messages in the conversation',
    source: 'Agent conversation',
    proof: ai('quote', 'Their exact words when answering', 'string', ''),
    recordingAck: ai('recording_ack', 'True if they carried on after hearing the call may be recorded', 'boolean', false),
  }),
  // Team
  createStaffTask: tool('createStaffTask', 'team', {
    operation: 'create_task',
    title: ai('title', 'What the team should do'),
    details: ai('details', 'Context the team needs', 'string', ''),
    priority: ai('priority', PRIORITY_HINT, 'string', 'medium'),
  }),
  // Jeffi Stores: customer
  getOrder: tool('getOrder', 'jeffi_stores', { resource: 'order', operation: 'get' }),
  findOrders: tool('findOrders', 'jeffi_stores', { resource: 'order', operation: 'search', limit: ai('limit', 'How many orders, 1 to 10', 'number', 5) }),
  trackShipment: tool('trackShipment', 'jeffi_stores', {
    resource: 'order',
    operation: 'track',
    order: ai('order_number', 'Another order of the same customer by number; empty for the order of this conversation', 'string', ''),
  }),
  confirmCodOrder: tool('confirmCodOrder', 'jeffi_stores', {
    resource: 'order',
    operation: 'confirm_cod',
    confirmed: ai('confirmed', 'yes if the customer confirmed the order, no if they do not want it'),
    note: ai('note', 'Their reason in their own words', 'string', ''),
  }),
  sendReviewLink: tool('sendReviewLink', 'jeffi_stores', {
    resource: 'review',
    operation: 'request',
    product: ai('product_id', 'The product to review; empty picks the first one they have not reviewed', 'string', ''),
  }),
  recordRating: tool('recordRating', 'jeffi_stores', {
    resource: 'review',
    operation: 'record_rating',
    rating: ai('rating', 'Stars from 1 to 5', 'number'),
    comment: ai('comment', 'Their comment in their own words', 'string', ''),
  }),
  getReviewStatus: tool('getReviewStatus', 'jeffi_stores', { resource: 'review', operation: 'get_status' }),
  getAbandonedCheckout: tool('getAbandonedCheckout', 'jeffi_stores', { resource: 'checkout', operation: 'get_abandoned' }),
  sendCheckoutLink: tool('sendCheckoutLink', 'jeffi_stores', {
    resource: 'checkout',
    operation: 'send_link',
    via: ai('channel', 'whatsapp when they asked for the link, sms for a reminder they did not ask for', 'string', 'whatsapp'),
  }),
  sendPaymentLink: tool('sendPaymentLink', 'jeffi_stores', { resource: 'payment_link', operation: 'create' }),
  checkDelivery: tool('checkDelivery', 'jeffi_stores', { resource: 'store', operation: 'check_delivery', pincode: ai('pincode', 'Six-digit pincode') }),
  searchProducts: tool('searchProducts', 'jeffi_stores', {
    resource: 'product',
    operation: 'search',
    query: ai('query', 'What they are looking for'),
    limit: ai('limit', 'How many products, 1 to 8', 'number', 5),
  }),
  getProduct: tool('getProduct', 'jeffi_stores', { resource: 'product', operation: 'get', product: ai('product_id', 'The product id from a search, or its slug') }),
  sendProductLink: tool('sendProductLink', 'jeffi_stores', { resource: 'product', operation: 'send_link', product: ai('product_id', 'The product id from a search, or its slug') }),
  getStoreInfo: tool('getStoreInfo', 'jeffi_stores', { resource: 'store', operation: 'get_info' }),
  createSupportTicket: tool('createSupportTicket', 'jeffi_stores', {
    resource: 'support_ticket',
    operation: 'create',
    summary: ai('summary', 'What the customer said and needs, so the team can pick it up'),
    priority: ai('priority', PRIORITY_HINT, 'string', 'medium'),
  }),
  // Jeffi Stores: owner. Each read asks the one part it used to give.
  getStoreStatus: tool('getStoreStatus', 'jeffi_stores', { resource: 'store', operation: 'get_status' }),
  getSetupChecklist: tool('getSetupChecklist', 'jeffi_stores', { resource: 'store', operation: 'get_status', include: ['checklist'] }),
  getKybStatus: tool('getKybStatus', 'jeffi_stores', { resource: 'store', operation: 'get_status', include: ['kyb'] }),
  getWalletStatus: tool('getWalletStatus', 'jeffi_stores', { resource: 'store', operation: 'get_status', include: ['wallet'] }),
  getPlanOptions: tool('getPlanOptions', 'jeffi_stores', { resource: 'store', operation: 'get_status', include: ['plans'] }),
  sendOwnerLink: tool('sendOwnerLink', 'jeffi_stores', {
    resource: 'store',
    operation: 'send_link',
    page: ai('page', 'dashboard, setup, kyb, wallet, plans, whatsapp, domains or support'),
  }),
  createOwnerTicket: tool('createOwnerTicket', 'jeffi_stores', {
    resource: 'store',
    operation: 'create_owner_ticket',
    summary: ai('summary', 'What the owner needs, in a sentence or two'),
  }),
}

export const UPGRADES_APPS: Record<string, Upgrade> = {
  ...SHOWCASE,
  ...CONTACTS,
  ...STORES,
  ...TEAM,
  ...Object.fromEntries(Object.entries(TOOLS).map(([name, up]) => [`tool.${name}`, up])),
}
