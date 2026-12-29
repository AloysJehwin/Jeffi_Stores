import { saidNo } from '../../said-no'
import type { NodeResult } from '../types'
import { ask, asData, clip, DATA_RULE, metered, parseJsonObject } from './ai-util'
import { isDry, obj, runTool, text } from './apps-shared'
import { errText } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// "Save details": the owner's answer on WhatsApp, taken as the call takes details. What they say about the business goes
// into the site's facts through addDetails, never as a change to the page. A no records them as not interested, as on a
// call. Anything else (a question, a wish, a voice note or picture) is left for the team.

type Port = 'saved' | 'no' | 'other'

/** The owner's own words on WhatsApp: the facts count as said in a chat (lead-facts.ts toolSource). */
const OWNER = 'outreach:whatsapp'

const SYSTEM = [
  'The owner of a small business answered our WhatsApp question about the free website we are making for them.',
  'Reply with JSON only: {"no": true or false, "details": {...}}.',
  '"no" is true when they say in any way or language that they do not want the website, are not interested, want it removed, or want no more calls or messages; details given along with that still make it a no. A time not to call, such as "not before 10", is not a no.',
  '"details" holds only what they state about their business: business_name, owner_name, city, what_they_do, audience, highlights (a list of at most 6 short points), hours, address, phone, whatsapp, email, years_running (a number).',
  'Leave out anything they did not say and anything they ask us not to show. A wish about the look of the page, or a question, is not a detail.',
  'Write the values in English, except names and addresses, which stay as written.',
  DATA_RULE,
].join(' ')

const s = (v: unknown, n: number): string => (typeof v === 'string' || typeof v === 'number' ? clip(v, n) : '')

/** The model's details as addDetails' arguments, within its limits; what is empty is left out. */
function detailArgs(v: unknown): Record<string, unknown> {
  const d = obj(v)
  const given = obj(d.contact)
  const contact = Object.fromEntries((['phone', 'whatsapp', 'email'] as const).map(k => [k, s(given[k] ?? d[k], k === 'email' ? 120 : 60)]).filter(([, x]) => x))
  const highlights = (Array.isArray(d.highlights) ? d.highlights : []).map(h => s(h, 200)).filter(Boolean).slice(0, 6)
  const years = Math.round(Number(d.years_running))
  const args: Record<string, unknown> = {
    business_name: s(d.business_name, 120),
    owner_name: s(d.owner_name, 120),
    city: s(d.city, 120),
    what_they_do: s(d.what_they_do, 500),
    audience: s(d.audience, 500),
    hours: s(d.hours, 200),
    address: s(d.address, 300),
    ...(highlights.length ? { highlights } : {}),
    ...(Object.keys(contact).length ? { contact } : {}),
    ...(years >= 1 && years <= 150 ? { years_running: years } : {}),
  }
  return Object.fromEntries(Object.entries(args).filter(([, x]) => x !== ''))
}

/** What the answer says: a no, and the details in it. Null when the gateway is down or the reading is not JSON. */
async function readAnswer(answer: string): Promise<{ no: boolean; details: Record<string, unknown> } | null> {
  try {
    const j = parseJsonObject(await ask({ system: SYSTEM, user: asData(answer, 'answer'), maxTokens: 500, json: true }))
    return j ? { no: j.no === true, details: detailArgs(j.details) } : null
  } catch {
    return null
  }
}

const exit = (port: Port, output: Record<string, unknown>): NodeResult => ({ kind: 'next', port, output: { ok: true, sortedAs: port, saved: [], note: '', ...output } })

async function saveDetails(ctx: NodeContext): Promise<NodeResult> {
  const answer = text(ctx.config.text, 2000)
  // A voice note or a picture without words: somebody has to look at it.
  if (!answer) return exit('other', { text: '', reason: 'no_text', note: 'A voice note or picture, without words: open the chat.' })
  const read = saidNo(answer) ? { no: true, details: {} } : await readAnswer(answer)
  if (!read) return exit('other', { text: answer, reason: 'unread' })
  const dry = isDry(ctx)
  if (read.no) {
    // As markOutcome does on a call: the lead is not interested. A refusal (opted out meanwhile) changes nothing here.
    if (!dry) await runTool(ctx, 'markOutcome', { outcome: 'not_interested', note: answer.slice(0, 300) }, 'whatsapp', OWNER)
    return exit('no', { text: answer, ...(dry ? { dry: true, applied: false } : {}) })
  }
  const keys = Object.keys(read.details)
  if (!keys.length) return exit('other', { text: answer, reason: 'no_details' })
  if (dry) return exit('saved', { text: answer, saved: keys, dry: true, applied: false, wouldDo: read.details })
  const r = await runTool(ctx, 'addDetails', read.details, 'whatsapp', OWNER)
  if (!r.ok) {
    // Opted out on the way: the step fails and the run ends (endedByOptOut). Anything else: the team adds them by hand.
    if (r.error === 'opted_out' || r.error === 'suppressed') return { kind: 'fail', error: r.error }
    return exit('other', { text: answer, reason: 'not_saved', note: `\n(Not saved: ${r.error ?? 'failed'})` })
  }
  return exit('saved', { text: answer, saved: keys, missing: Array.isArray(obj(r.data).missing) ? obj(r.data).missing : [] })
}

export const showcaseDetails: NodeExecutor = metered({
  async execute(ctx) {
    try {
      return await saveDetails(ctx)
    } catch (e) {
      return { kind: 'fail', error: errText(e) }
    }
  },
})
