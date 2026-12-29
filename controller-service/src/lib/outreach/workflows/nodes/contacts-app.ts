import { contactConsent } from './consent'
import { contactCheck } from './contact-check'
import { contactHandoff, contactOptout } from './contact'
import { contactNote, contactTag, listAdd } from './data'
import { dryOut, failWith, inToolMode, isDry, lines, obj, out, runTool, safely, text, toolResult, viaExecutor } from './apps-shared'
import { saidYes } from './consent-answer'
import type { NodeContext, NodeExecutor } from './types'

// Contacts (resource-less service node): the run's contact, one operation at a time. Details, tags, notes and lists are written
// by the same code the old Contact nodes ran; consent, opt-out and hand-off go through their guards unchanged.

const SITE_TEXT = { businessName: 'business_name', whatTheyDo: 'what_they_do', audience: 'audience', hours: 'hours', address: 'address', style: 'style' } as const
const CONTACT_TEXT = { phone: 60, email: 120, whatsapp: 60 } as const

/** Tags as a list: one per line or comma, or an array already. */
const tagList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\n,]/) : [])
    .map(t => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean)

/** The details for their website, as the addDetails tool takes them. */
function siteArgs(raw: unknown): Record<string, unknown> {
  const site = obj(raw)
  const args: Record<string, unknown> = {}
  for (const [k, key] of Object.entries(SITE_TEXT)) {
    const v = text(site[k], key === 'what_they_do' ? 500 : 300)
    if (v) args[key] = v
  }
  const highlights = lines(site.highlights, 6)
  if (highlights.length) args.highlights = highlights
  const contact: Record<string, unknown> = {}
  for (const [k, max] of Object.entries(CONTACT_TEXT)) {
    const v = text(site[k], max)
    if (v) contact[k] = v
  }
  if (site.useCalledNumber === true || site.useCalledNumber === 'true') contact.use_called_number = true
  if (Object.keys(contact).length) args.contact = contact
  // Their years in business; 0 or blank is "not said".
  const years = Number(typeof site.yearsRunning === 'string' ? site.yearsRunning.trim() : site.yearsRunning)
  if (Number.isInteger(years) && years >= 1 && years <= 150) args.years_running = years
  return args
}

async function update(ctx: NodeContext) {
  const c = ctx.config
  const basic = { owner_name: text(c.ownerName, 120), language: text(c.language, 10), category: text(c.category, 120), city: text(c.city, 120), note: text(c.note, 500) }
  const details = siteArgs(c.siteDetails)
  const accountEmail = text(c.accountEmail, 120)
  const site = Object.keys(details).length > 0
  // The website details carry the owner name, city and language with them; the record's own tool takes the rest.
  const lead: Record<string, string> = {}
  for (const [k, v] of Object.entries(basic)) if (v && !(site && (k === 'owner_name' || k === 'city' || k === 'language'))) lead[k] = v
  if (site) for (const k of ['owner_name', 'city', 'language'] as const) if (basic[k]) details[k] = basic[k]
  if (!site && !Object.keys(lead).length && !accountEmail) return failWith('nothing_to_update')
  if (isDry(ctx)) return dryOut('update', { ...lead, ...(site ? { siteDetails: details } : {}), ...(accountEmail ? { accountEmail } : {}) })
  const done: Record<string, unknown> = {}
  // addDetails and setAccountEmail are voice and WhatsApp tools; they run as the WhatsApp channel they would use with this contact.
  if (site) {
    const r = await runTool(ctx, 'addDetails', details, 'whatsapp')
    if (!r.ok) return failWith(r.error ?? 'failed')
    Object.assign(done, r.data ?? {})
  }
  if (Object.keys(lead).length) {
    const r = await runTool(ctx, 'updateLead', lead)
    if (!r.ok) return failWith(r.error ?? 'failed')
    Object.assign(done, r.data ?? {})
  }
  if (accountEmail) {
    const r = await runTool(ctx, 'setAccountEmail', { email: accountEmail }, 'whatsapp')
    if (!r.ok) return failWith(r.error ?? 'failed')
    done.accountLinked = true
  }
  return out({ ok: true, ...done })
}

export const contacts: NodeExecutor = {
  execute: safely(async ctx => {
    const c = ctx.config
    switch (String(c.operation ?? 'get')) {
      case 'get':
        return toolResult(await runTool(ctx, 'getLead', {}))
      case 'update':
        return update(ctx)
      case 'tag': {
        const tags = tagList(c.tags)
        const mode = c.mode === 'remove' ? 'remove' : 'add'
        if (!tags.length) return failWith('no_tags')
        if (isDry(ctx)) return dryOut('tag', { tags, mode })
        return viaExecutor(ctx, contactTag, { tags, mode })
      }
      case 'add_note': {
        const note = text(c.text, 500)
        if (!note) return failWith('empty_note')
        if (isDry(ctx)) return dryOut('add_note', { text: note })
        return viaExecutor(ctx, contactNote, { text: note })
      }
      case 'record_consent': {
        if (inToolMode(ctx)) {
          // An agent's tool saves the answer the way the voice tool always has: with the conversation as evidence.
          const yes = saidYes(c.consent)
          const quote = text(c.proof, 300)
          if (isDry(ctx)) return dryOut('record_consent', { whatsapp: yes, quote })
          const r = await runTool(ctx, 'recordConsent', { whatsapp: yes, recording_ack: saidYes(c.recordingAck), ...(quote ? { quote } : {}) }, 'whatsapp')
          return r.ok ? out({ ok: true, decision: yes ? 'yes' : 'no', consented: yes, recorded: true }) : failWith(r.error ?? 'failed')
        }
        // Records nothing on a dry run, and reads the answer from the run's data (never a typed yes): see contact.consent.
        return viaExecutor(ctx, contactConsent, { consent: c.consent, wording: c.wording, source: c.source, proof: c.proof, to: c.to }, (port, o) => ({ decision: port, ...o }))
      }
      case 'opt_out': {
        const tool = inToolMode(ctx)
        if (isDry(ctx)) return tool ? dryOut('opt_out', {}) : { kind: 'end', outcome: 'opted_out', output: { dry: true, ok: true, applied: false, operation: 'opt_out' } }
        if (!tool) return contactOptout.execute(ctx)
        // As a tool the run goes on (the agent says goodbye); the contact is already on the do-not-contact list.
        const r = await runTool(ctx, 'optOut', {})
        return r.ok ? out({ ok: true, optedOut: true }) : failWith(r.error ?? 'optout_failed')
      }
      case 'check_reachable':
        return viaExecutor(ctx, contactCheck, { channel: c.channel, to: c.to }, (port, o) => ({ reachable: port === 'ok', ...o }))
      case 'hand_off': {
        const reason = text(c.reason, 300) || 'Workflow hand-off'
        const team = c.teamChat === true || c.teamChat === 'true' ? { teamChat: true, teamRole: text(c.teamRole, 40) || null, teamMember: text(c.teamMember, 40) || null } : {}
        if (isDry(ctx)) return dryOut('hand_off', { reason, ...team })
        return viaExecutor(ctx, contactHandoff, { reason, ...team })
      }
      case 'add_to_list': {
        const listId = text(c.listId, 80)
        if (!listId) return failWith('list_not_found')
        if (isDry(ctx)) return dryOut('add_to_list', { listId })
        return viaExecutor(ctx, listAdd, { listId })
      }
      default:
        return failWith('unknown_operation')
    }
  }),
}
