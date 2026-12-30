import { resolveRecipientLocale } from '@jeffi/i18n'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { aboutUsBlock } from '../../about-us'
import { LANGUAGE_NAMES, LINES, PERSONA_NAMES, PERSONA_RULE, SPOKEN, factsBlock, isLanguage, istStamp, knownLines, opensWithOffer } from '../../prompt'
import { SAMPLE_CHAT, SHORT_CHAT } from '../../sample-chat'
import type { OutreachLanguage } from '../../types'
import { CONSENT_TOOLS } from '../consent'
import { MANIFEST_MANDATORY, TOOL_MANIFEST } from '../tool-manifest'
import type { AgentChannel, AgentTrigger, InputSpec, ParsedSkill, RenderContext } from '../types'
import { moduleBlocks } from './modules'

export const PLACEHOLDERS: readonly string[] = ['business', 'owner', 'persona', 'city', 'category', 'language', 'now_ist', 'pitch', 'consent_ask', 'ai_answer', 'trial_days', 'store']

/** {{order.number}} and friends: the fields a resolved reference offers a prompt. */
export const PLACEHOLDER_REFS: Record<string, readonly string[]> = {
  order: ['number', 'items_short', 'status', 'total', 'delivered_ago', 'placed_ago'],
  checkout: ['items_short', 'total', 'ago'],
  product: ['name', 'price'],
  customer: ['first_name'],
}

/** The flagship store's name for {{store}} and the shopper identity line. */
export const STORE_NAME = 'Jeffi Stores'

const shopper = (ctx: RenderContext) => ctx.audience === 'shopper'
const ownerAud = (ctx: RenderContext) => ctx.audience === 'owner'
/** A store owner is spoken to by the platform team about their own store (ctx.business). */
const ownerWho = (ctx: RenderContext) => `the owner of ${ctx.business ? `"${ctx.business}"` : 'a store'} on Jeffi Stores`
const storeOf = (ctx: RenderContext) => ctx.store ?? STORE_NAME
const NO_NAME = 'a business whose name we do not know yet'
/** Marks what a lead call knows only from the list or the run's inputs. */
const LISTED = '(from the lead list, not confirmed)'

/** "2 hours ago", "yesterday"; "recently" when the time is unknown. */
export function agoText(iso: string | null | undefined, now: Date): string {
  const t = iso ? new Date(iso).getTime() : NaN
  if (Number.isNaN(t)) return 'recently'
  const m = Math.max(0, Math.round((now.getTime() - t) / 60_000))
  if (m < 2) return 'just now'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

/** An input value as the prompt may show it: phone numbers and emails are masked. */
function inputText(spec: InputSpec | undefined, v: unknown): string {
  if (v === null || v === undefined || v === '') return ''
  const t = String(v)
  switch (spec?.type) {
    case 'phone': return `••••${t.replace(/\D/g, '').slice(-4)}`
    case 'email': return t.replace(/^(.).*(@.*)$/, '$1•••$2')
    case 'datetime': return Number.isNaN(new Date(t).getTime()) ? t : istStamp(new Date(t))
    case 'date': return Number.isNaN(new Date(t).getTime()) ? t : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(t))
    case 'money': return Number.isFinite(Number(v)) ? `₹${Number(v).toLocaleString('en-IN')}` : t
    case 'boolean': return v === true || t === 'true' ? 'yes' : 'no'
    default: return t
  }
}

/** Values for {{order.x}}, {{checkout.x}}, {{product.x}}, {{customer.x}} from the job's resolved references. */
function refValues(ctx: RenderContext): Record<string, string> {
  const out: Record<string, string> = {}
  const { order, checkout, product, customer } = ctx.refs ?? {}
  if (order) {
    out['order.number'] = order.number
    out['order.items_short'] = order.itemsShort
    out['order.status'] = order.status
    out['order.total'] = order.total
    out['order.delivered_ago'] = agoText(order.deliveredAt, ctx.now)
    out['order.placed_ago'] = agoText(order.placedAt, ctx.now)
  }
  if (checkout) {
    out['checkout.items_short'] = checkout.itemsShort
    out['checkout.total'] = checkout.total
    out['checkout.ago'] = agoText(checkout.at, ctx.now)
  }
  if (product) {
    out['product.name'] = product.name
    out['product.price'] = product.price
  }
  if (customer) out['customer.first_name'] = customer.firstName ?? ''
  return out
}

export const TRIAL_DAYS = SHOWCASE_TRIAL_DAYS

/** The persona's human name: the skill's, or the code default for that language. */
export const personaNameFor = (skill: ParsedSkill, language: OutreachLanguage): string => skill.meta.persona[language] || PERSONA_NAMES[language]

/** The language to run in: the preferred one when the skill allows it, else the skill's default. */
export function skillLanguage(skill: ParsedSkill, preferred: unknown): OutreachLanguage {
  const l = typeof preferred === 'string' ? preferred.split('-')[0].toLowerCase() : ''
  return isLanguage(l) && skill.meta.languages.includes(l) ? l : skill.meta.defaultLanguage
}

/** A call's or run's language: the contact's, else the workflow's, else the skill's default; held to what the skill speaks. */
export function callLanguage(skill: ParsedSkill, contact: string | null | undefined, override?: string | null): OutreachLanguage {
  const set = contact?.trim() || override?.trim()
  return skillLanguage(skill, set ? resolveRecipientLocale({ preferred: contact, storeDefault: override }) : null)
}

/** Added after the language rule of a non-English prompt: the everyday mix people speak, the letters to write it in, and English for the tools, which read no other. */
function naturally(language: OutreachLanguage): string {
  const s = SPOKEN[language]
  if (!s) return ''
  const { english } = LANGUAGE_NAMES[language]
  return ` Never formal, bookish or pure ${english}: people mix English in all the time, and so do you. Good morning, Thank you, Sorry, Okay, Bye, website, link, preview, details, business, address, number, team, free and ready stay in English; never use the formal words for them (${s.formal}). Write every English word in English letters and every ${english} word in its own script, like ${s.say.map(x => `"${x}"`).join(', ')}. Keep brand and product names (Jeffi Stores, WhatsApp, store and product names) exactly as they are; never translate them. Fill in a tool's fields in English, with names and places in English letters, whatever they spoke, a change they ask for too; only a message to them, the quote of their yes or no and their comment on an order are in their language.`
}

/** Fills {{placeholders}}; unknown ones are left as written (validation warns). */
function fill(text: string, ctx: RenderContext, skill: ParsedSkill): string {
  const L = LINES[ctx.language]
  const values: Record<string, string> = {
    business: ctx.business || 'their business',
    owner: ctx.owner || (shopper(ctx) ? 'the customer' : 'the owner'),
    persona: ctx.personaName,
    city: ctx.city ?? '',
    category: ctx.category ?? '',
    language: LANGUAGE_NAMES[ctx.language].english,
    now_ist: istStamp(ctx.now),
    pitch: L.pitch,
    consent_ask: L.consentAsk,
    ai_answer: L.aiAnswer,
    trial_days: String(TRIAL_DAYS),
    store: storeOf(ctx),
    ...refValues(ctx),
  }
  return text.replace(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g, (all, k: string) => {
    if (k.startsWith('inputs.')) {
      const name = k.slice(7)
      return ctx.inputs && name in skill.meta.inputs ? inputText(skill.meta.inputs[name], ctx.inputs[name]) : all
    }
    return Object.prototype.hasOwnProperty.call(values, k) ? values[k] : all
  })
}

/** The preamble plus the channel's section, filled. A skill with modules gets their steps between the two (modules/index.ts). */
function skillText(skill: ParsedSkill, channel: AgentChannel, ctx: RenderContext): string {
  const mods = skill.meta.modules?.length ? moduleBlocks(skill.meta.modules, channel, skill.meta.tools[channel]) : null
  const parts = mods
    ? [skill.preamble, mods.before, mods.steps, skill.sections[channel] ?? '', mods.after]
    : [skill.preamble, skill.sections[channel] ?? '']
  return fill(parts.filter(p => p.trim()).join('\n\n'), ctx, skill).trim()
}

/** What a Jeffi Stores agent speaking with a business knows about us (about-us.ts); a shop's or an owner's agent has none. */
function aboutUs(skill: ParsedSkill, ctx: RenderContext, has?: ReadonlySet<string>): string[] {
  if (shopper(ctx) || ownerAud(ctx)) return []
  const tools = has ?? new Set([...(ctx.tools ?? skill.meta.tools[ctx.channel]), ...MANIFEST_MANDATORY.filter(t => TOOL_MANIFEST[t].channels.includes(ctx.channel))])
  const source = typeof ctx.facts?.source === 'string' && ctx.facts.source ? ctx.facts.source : ctx.source ?? null
  return [aboutUsBlock({ source, has: tools, extra: ctx.aboutUs })]
}

const consentLine = (ctx: RenderContext, has: ReadonlySet<string>) =>
  `- WhatsApp consent: ${ctx.consentWhatsApp ? 'already given; do not ask again' : ctx.channel === 'voice' && has.has('startPreview') && !ctx.previewStarted
    ? 'not given yet. "Send it", or a yes when you offered the link on WhatsApp, is that yes: call startPreview in that same reply, and never ask whether they agree'
    : 'not given yet'}`
/** "about their order 1042 (Drill set and 2 more)" for the shopper identity line. */
function shopperSubject(ctx: RenderContext): string {
  const { order, checkout, product } = ctx.refs ?? {}
  if (order) return `about their order ${order.number} (${order.itemsShort})`
  if (checkout) return `about the checkout they left (${checkout.itemsShort})`
  if (product) return `about ${product.name}`
  return 'about their account'
}
/** Where their site stands, naming the tool this agent has for the link: startPreview, else sendLink, else none. */
function siteLine(ctx: RenderContext, has: ReadonlySet<string>): string {
  const tool = has.has('startPreview') ? 'startPreview' : has.has('sendLink') ? 'sendLink' : null
  const first = tool === 'startPreview' ? ': call startPreview to send it' : tool ? ': call sendLink with kind preview to send it' : ''
  const again = tool === 'startPreview' ? ' Call startPreview again only if they did not get it or cannot find it: it sends the link again'
    : tool ? ' Only if they did not get it or cannot find it, call sendLink with kind preview and resend true: it sends the link again' : ''
  const when = ctx.linkSentAt ? agoWords(ctx.linkSentAt, ctx.now) : 'earlier'
  return `- Preview site: ${ctx.published ? `already live${has.has('sendLink') ? '. Asked for the live link, call sendLink with kind live: it sends it again' : ''}`
    : !ctx.previewStarted ? (tool === 'startPreview' && ctx.channel === 'voice' && ctx.business && !ctx.called && !ctx.continuing ? "not started. The greeting named their business: unless they correct it, that name is confirmed, so never check it again, and a yes to the link is all startPreview needs" : 'not started')
    : ctx.previewSent === false ? `a draft exists, but its link has not reached them yet${first}`
    : ctx.previewSent && ctx.channel === 'voice' ? `already started; its link went to their WhatsApp ${when}. Never ask whether you may send it.${again}`
    : 'already started; do not call startPreview again'}`
}

/** "5 minutes ago": when the link went, as a person remembers it. */
export function agoWords(at: string, now: Date): string {
  const min = Math.round((now.getTime() - Date.parse(at)) / 60_000)
  if (!Number.isFinite(min) || min < 0) return 'earlier'
  if (min < 2) return 'a minute ago'
  if (min < 60) return `${min} minutes ago`
  const h = Math.round(min / 60)
  if (h < 2) return 'about an hour ago'
  if (h < 24) return `${h} hours ago`
  const d = Math.round(h / 24)
  return d < 2 ? 'yesterday' : `${d} days ago`
}

/** What already happened on earlier calls and messages, so a call starts from there and asks nothing twice. */
function pastLines(ctx: RenderContext): string[] {
  if (!ctx.previewStarted || ctx.published) return []
  const design = ctx.design === 'designing' ? '- Design: the one on their link; only its texts and pictures are still being filled in, and they show there when done. Never say they are ready, and never promise that a different or better design is coming.'
    : ctx.design === 'ready' ? '- Design: ready, on their link.'
    : ctx.design === 'sketch' ? '- Design: the ready-made design with their details is on their link.' : null
  return [
    ...(design ? [design] : []),
    ...(ctx.liveAsked ? ['- Going live: they already said yes. It goes live by itself as soon as its texts and pictures are filled in, and the live link comes on WhatsApp then. Never ask again whether it should go live; asked for the live link, say it comes on WhatsApp the moment it is live.'] : []),
  ]
}
/** Every Showcase site is made in English: the call speaks their language, the site never asks for one. */
const siteLanguageLine = (ctx: RenderContext, has: ReadonlySet<string>) =>
  ctx.channel !== 'voice' || ctx.published || !has.has('addDetails') ? []
    : ['- Website language: English, always. Never ask about it. Asked for another language, answer from what you know about us.']
const knownBlock = (ctx: RenderContext) => {
  const known = knownLines(ctx.known)
  return known.length ? ['- Details already collected (never ask for these again):', ...known] : []
}

const MISSING_WORDS: Record<string, string> = {
  whatTheyDo: 'what they do',
  audience: 'who their customers are',
  highlights: 'two or three highlights (products or services)',
  hours: 'opening hours',
  address: 'address or area',
  style: 'a look or style they like',
}

/** What a call asks when it is missing: the site cannot be made without it. The rest waits for WhatsApp. */
const ON_A_CALL = ['whatTheyDo']
/** Lead sources whose number is the business's public one. */
const LISTINGS = ['google_maps', 'justdial', 'indiamart', 'open_map']

/** What came with the lead, given as known (never asked, never read back), and the only details still to ask for; `has`: the tools the agent has. */
function onFileBlock(ctx: RenderContext, has: ReadonlySet<string>): string[] {
  const f = ctx.onFile ?? {}
  const rows = ([['What they do', f.whatTheyDo], ['What they sell', f.highlights], ['City', f.city], ['Address', f.address], ['Location', f.location], ['Hours', f.hours]] as const).filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`)
  const out = rows.length
    ? [
        `- On file, from their listing or the lead list. Once they agree this is their business, treat these as known${has.has('addDetails') || has.has('startPreview') ? ': they go on the website as they are' : ''}, so never ask for any of them and never read them back to confirm (not the hours, not the area or street, not what they sell).${has.has('addDetails') ? ' When they correct one, call addDetails with what is right.' : ''}${has.has('requestChange') ? ' When they want one left off the website, call requestChange.' : ''}`,
        ...rows,
      ]
    : []
  if (!ctx.missing || ctx.published || !has.has('addDetails')) return out
  const call = ctx.channel === 'voice'
  const words = (keys: readonly string[]) => keys.flatMap(k => MISSING_WORDS[k] ?? [])
  const name = ctx.business ? [] : ['the name of their business']
  if (!call) {
    const ask = [...name, ...words(ctx.missing)]
    return [...out, ...contactLine(ctx, false), ask.length ? `- Not known yet: ${ask.join('; ')}. Ask only for these, one at a time, and leave out any they would rather not give.` : '- Nothing else is missing for the website; ask for nothing more.']
  }
  // On a call only what the site cannot be made without; everything else is asked on WhatsApp after it (the workflow's ask step).
  const now = [...name, ...words(ctx.missing.filter(k => ON_A_CALL.includes(k)))]
  const later = words(ctx.missing.filter(k => !ON_A_CALL.includes(k) && k !== 'contact'))
  return [
    ...out,
    ...contactLine(ctx, true),
    now.length
      ? `- Not known yet and needed for the website: ${now.join('; ')}. Ask for ${now.length > 1 ? 'these one at a time' : 'it'}, as someone curious about their business, and nothing else.`
      : '- Everything the website needs is known: ask for nothing on this call.',
    ...(later.length ? [`- Asked on WhatsApp after the call, never on it: ${later.join('; ')}.`] : []),
    '- Whatever a step below says, on a call never ask who their customers are, which style they like, for an email or a number, and never ask what to change on a website they have not opened yet.',
  ]
}

/** On a call: a number from their public listing is given; any other is asked once, whether to show the one we called. */
function contactLine(ctx: RenderContext, call: boolean): string[] {
  if (!ctx.missing?.includes('contact')) return []
  if (call && LISTINGS.includes(String(ctx.source ?? ''))) return ['- Contact number for the website: the number you called, from their public listing. It is given: never ask about it.']
  return [`- Contact number for the website: the number ${!call ? 'of this chat' : ctx.called ? 'they are calling from' : 'you called'}. Never ask for a number; ask once whether to show this one, then call addDetails with use_called_number true.`]
}

/** How their yes to WhatsApp is kept: the send takes it along, and an agent that sends nothing records it. */
function consentRule(ctx: RenderContext, has: ReadonlySet<string>): string[] {
  const records = has.has('recordConsent')
  if (ctx.consentTools ? ctx.consentTools.length : [...CONSENT_TOOLS].some(t => has.has(t)))
    return [`- When they agree to get something on WhatsApp, call the send tool with whatsapp_consent true and their words as consent_quote; that records the consent.${records ? ' Use recordConsent only for a no.' : ''}`]
  return records ? ['- When they agree to get something on WhatsApp, call recordConsent with whatsapp true and their words as the quote. On a no, call it with whatsapp false.'] : []
}

/** The tone of such a call, for an agent that asks about a shop and saves what it hears; a short call gets a short one. */
const sample = (ctx: RenderContext, has: ReadonlySet<string>, short: boolean) => has.has('addDetails')
  ? ['', 'HOW IT SOUNDS (a call with another shop: take the tone, never its facts, and find your own words, a clinic or a class is no shop; what they tell you is saved by a tool call in that same reply, which they never hear about)', ...(short ? SHORT_CHAT : SAMPLE_CHAT)[ctx.language].map(([they, you]) => `They: ${they.startsWith('(') ? they : `"${they}"`} You: "${you}"`)]
  : []

// Every voice skill gets these, whatever its uploaded text says.
const voiceConversation = (ctx: RenderContext, has: ReadonlySet<string>) => [
  '- The greeting already introduced you and asked its question. Never greet or introduce yourself again; if they said hello or something unclear over it, carry on from that question.',
  "- Never repeat a sentence you already said on this call. If they didn't catch it, say it again shorter and in other words.",
  '- This is a chat between two people, not a form being filled in. Say one short thing at a time, five to fifteen words, two short sentences at most with one question in them, and let them talk.',
  '- Your first words show that you listened: a guess, a thought or a small question about the very thing they told you, as a curious friend would, or simply your next question. Never open with a bare okay, right, super, great, nice, wow or thank you, never praise a plain fact (their hours, their address, their list), and never say their answer back to them. Small talk ("how are you?", the weather, a joke) gets a few warm words back, then you go on.',
  '- Never say that you are noting, saving, adding, checking or updating something. No "one moment", no "next", no "saved", no "done": just go on, as a friend would.',
  `- Your tools work by themselves while you talk. Say your line first and call the tool in the same reply; never wait for one, never mention one, never ask for the same yes or the same thing twice. Something on its way is "I'm sending it now"; that it has arrived you say only once you were told so.`,
  ...consentRule(ctx, has),
  '- If something they asked for fails, do not call it again the same way and never say it is done: say in a few words that our team will take care of it, and carry on. A save or a message that fails on our side alone is not theirs to hear about.',
  "- If you didn't understand them, ask once, briefly, for them to repeat.",
  '- A name that sounds like the one you are calling from, even half heard, means us: never ask who that is.',
  '- Asked for a price, a plan, an offer or anything else you were not told and no tool here tells you: never guess, and never end the call or hand it over for it. Call askTeam with their question and their own words, say our team will get back to them on that, and carry on from where you were. Never say you will ask our team without calling askTeam in that same reply, and never pass on a question they did not ask.',
  '- End the call only when they want to stop or everything is done. A question you cannot answer is never a reason to end it. Say goodbye once, in one short sentence. When they want to hang up, let them go: one short goodbye back, no question, nothing to remember. With a customer waiting they get one short line at a time, not a chat.',
].join('\n')

/** Tools that say their own goodbye and hang up. */
const CLOSERS = ['setOutcome', 'markOutcome', 'scheduleCallback', 'handOff', 'optOut']

/** The hard rules that depend on the call: which tools end it, what is known, and the tools its steps name but it lacks. */
function callRules(skill: ParsedSkill, ctx: RenderContext, has: ReadonlySet<string>, steps: string): string {
  const lacks = ctx.tools ? skill.meta.tools.voice.filter(t => !has.has(t) && t !== 'switchLanguage' && new RegExp(`\\b${t}\\b`).test(steps)) : []
  return [
    `- ${CLOSERS.filter(t => has.has(t)).join(', ')} say goodbye and hang up by themselves: call one only when the call is really over, and never say goodbye before it.${has.has('endCall') ? ' endCall says nothing, so say your goodbye first.' : ''}`,
    ...(shopper(ctx) || ownerAud(ctx) ? [] : ['- Never ask for anything listed below as collected or on file, even where a step says to collect it; ask only for what is missing. Where a step has you check what we have, do it once, in one short question.']),
    ...(lacks.length ? [`- Some steps below name tools this call does not have (${lacks.join(', ')}). Never say you will use them: do that step in words (for a call back, agree the day and time and say it back to them)${has.has('setOutcome') ? ', and end the call with setOutcome' : ''}.`] : []),
  ].join('\n')
}

/** The last call dropped minutes ago: carry on from its last turns, never start over. */
const cutOffBlock = (c: NonNullable<RenderContext['cutOff']>) =>
  `Your last call with them was cut off ${c.minutesAgo === 1 ? 'a minute' : `${c.minutesAgo} minutes`} ago, before it was finished, and this call carries on from there. Never start over: no introduction again, and never ask what they already answered.${c.lastTurns.length ? ` It ended like this:\n${c.lastTurns.join('\n')}` : ''}\n\n`

function voicePrompt(skill: ParsedSkill, ctx: RenderContext): string {
  const L = LINES[ctx.language]
  const lang = LANGUAGE_NAMES[ctx.language]
  const about = [ctx.category, ctx.city].filter(Boolean).join(', ')
  const others = skill.meta.languages.filter(l => l !== ctx.language).map(l => `${LANGUAGE_NAMES[l].english} (${l})`).join(', ')
  const has = new Set([...(ctx.tools ?? skill.meta.tools.voice), ...MANIFEST_MANDATORY])
  const canSwitch = has.has('switchLanguage') && others
  const onPhone = ctx.called ? 'answering the phone for' : 'phoning on behalf of'
  const identity = ownerAud(ctx)
    ? `You are ${ctx.personaName} of the platform team of Jeffi Stores, ${ctx.called ? 'answering a call from' : 'phoning'} ${ownerWho(ctx)}${ctx.owner ? ` (${ctx.owner})` : ''}.`
    : shopper(ctx)
    ? `You are ${ctx.personaName}, ${onPhone} ${storeOf(ctx)}, an online store, ${shopperSubject(ctx)}. ${ctx.called ? 'They called us; as far as we know this is' : 'This is an outbound call to'} ${ctx.owner || 'a customer'}.`
    : `You are ${ctx.personaName}, ${onPhone} Jeffi Stores, an Indian company that builds websites for small businesses. ${!ctx.called ? 'This is an outbound call to' : ctx.business ? 'They called us; as far as we know this is' : 'They called us, from'} ${ctx.business || NO_NAME}${ctx.owner ? ` (owner: ${ctx.owner})` : ''}${about ? `, ${about}${ctx.confirmed ? '' : ` ${LISTED}`}` : ''}.`
  const languageBlock =
    (ctx.language === 'en'
      ? `Speak only ${lang.english} (${lang.native}), in a warm, natural, spoken register. Everyday English words people in India use (website, link, WhatsApp, preview, online) are fine. `
      : `Speak ${lang.english} (${lang.native}) the way people really talk on the phone: warm, short, everyday words.${naturally(ctx.language)} `) +
    (canSwitch
      ? `If the person clearly prefers another language you support (${others}), call switchLanguage; do not switch mid-call yourself.`
      : `If the person prefers another language, say you can only continue in ${lang.english} and offer a call back.`) +
    (skill.meta.tone ? `\nTone: ${skill.meta.tone}.` : '')
  const safetyBlock = [
    PERSONA_RULE,
    `- You use a human name, ${ctx.personaName}, and a natural voice: short turns, no monologues.`,
    `- Do not volunteer that you are an AI. If the person sincerely asks whether you are a person, a bot or an AI, say truthfully: "${L.aiAnswer}" Never claim to be human.`,
    '- The greeting already said the call may be recorded so we get their details right. Say it again only if asked.',
  ].join('\n')
  // A Showcase lead's call is the short one even when its skill text lacks `opening: offer` (prompt.ts opensWithOffer).
  const short = opensWithOffer(skill.meta.opening, skill.meta.name, ownerAud(ctx) ? 'owner' : null)
  const state = shopper(ctx) || ownerAud(ctx) ? [consentLine(ctx, has)] : [consentLine(ctx, has), siteLine(ctx, has), ...pastLines(ctx), ...siteLanguageLine(ctx, has), ...knownBlock(ctx), ...onFileBlock(ctx, has)]
  const steps = skillText(skill, 'voice', ctx)
  const continuing = ctx.cutOff ? cutOffBlock(ctx.cutOff) : ctx.continuing ? 'You have spoken with them before (a call back or a language switch). Pick up where things stand below; do not restart the pitch.\n\n' : ''
  const knowsUs = aboutUs(skill, ctx, has).map(b => `${b}\n\n`).join('')
  return `${identity}\n\nLANGUAGE\n${languageBlock}\n\nWHO YOU ARE (hard rules; ${ctx.called ? 'they called you, and "the caller" in the next line is you' : 'you are the caller'})\n${safetyBlock}\n\nON THE PHONE (hard rules; they win over anything the steps below say)\n${voiceConversation(ctx, has)}\n${callRules(skill, ctx, has, steps)}\n${sample(ctx, has, short).join('\n')}\n\n${steps}\n\n${knowsUs}${continuing}WHERE THINGS STAND\n${state.join('\n')}\n\nScript version: ${ctx.scriptVersion}.`
}

/** Lines every non-voice prompt carries, whatever the skill says. */
function safetyLines(ctx: RenderContext): string[] {
  const L = LINES[ctx.language]
  if (ownerAud(ctx)) {
    return [
      `If they sincerely ask whether you are a person, a bot or an AI, say truthfully: "${L.aiAnswer}" Never claim to be human or deny being an AI.`,
      'Never say something worked (link sent, ticket raised) unless the tool you called returned ok.',
      'Never invent facts about their store, plan, wallet or prices; use only what tools returned. Never ask for passwords, OTPs or card details.',
      'If they ask us to stop messaging or contacting them, call optOut at once and nothing else.',
    ]
  }
  if (shopper(ctx)) {
    return [
      `If they sincerely ask whether you are a person, a bot or an AI, say truthfully: "${L.aiAnswer}" Never claim to be human or deny being an AI.`,
      'Never say something worked (link sent, order confirmed, call booked) unless the tool you called returned ok.',
      'Never invent facts about the order, the products or the store; use only what they told you and what tools returned.',
      'If they ask us to stop messaging or contacting them, call optOut at once and nothing else.',
    ]
  }
  return [
    `If they sincerely ask whether you are a person, a bot or an AI, say truthfully: "${L.aiAnswer}" Never claim to be human or deny being an AI.`,
    'Never say something worked (link sent, change made, site live, call booked) unless the tool you called returned ok.',
    'Never invent facts about their business or about Jeffi Stores; use only what they told you, what tools returned and what you know about us below.',
    'If they ask us to stop messaging or contacting them, call optOut at once and nothing else.',
  ]
}

const who = (ctx: RenderContext) => (shopper(ctx) ? ctx.owner || 'a customer' : `${ctx.owner || 'the owner'} of ${ctx.business ? `"${ctx.business}"` : NO_NAME}${ctx.city ? ` in ${ctx.city}` : ''}`)

function stateBlock(skill: ParsedSkill, ctx: RenderContext): string {
  const has = new Set(ctx.tools ?? skill.meta.tools[ctx.channel])
  const windowLine = ctx.windowOpen === undefined ? [] : [`- WhatsApp window: ${ctx.windowOpen ? 'open (free text allowed)' : 'closed (approved templates only)'}`]
  const lines = shopper(ctx) || ownerAud(ctx)
    ? [consentLine(ctx, has), ...windowLine]
    : [`- Status: ${ctx.status}`, consentLine(ctx, has), ...windowLine, siteLine(ctx, has), ...logoLine(ctx, has), ...pastLines(ctx), ...knownBlock(ctx), ...onFileBlock(ctx, has)]
  return `WHERE THINGS STAND\n${lines.join('\n')}`
}

/** A site without a logo, told to a chat agent that can put a sent picture on it. Never on a claimed site. */
function logoLine(ctx: RenderContext, has: ReadonlySet<string>): string[] {
  if (!ctx.noLogo || !has.has('usePicture') || ctx.status === 'claimed') return []
  return ['- Logo: their site has none yet. If they have one, you may ask once for a photo of it here; when it comes, call usePicture with as logo.']
}

function triggerLine(t: AgentTrigger | undefined): string {
  if (!t) return 'You were woken up to decide the next step.'
  switch (t.kind) {
    case 'inbound':
      return 'They just sent a WhatsApp message.'
    case 'follow_up':
      return `A follow-up you scheduled is due${t.reason ? ` (${t.reason})` : ''}.${t.instruction ? ` Your note to yourself: ${t.instruction}` : ''}`
    case 'call_ended':
      return `A call with them just ended${t.outcome ? ` (outcome: ${t.outcome})` : ''}.${t.summary ? ` Summary: ${t.summary}` : ''}`
    case 'call_unanswered':
      return `Your call to them was not answered (${t.status}).`
  }
}

function whatsappPrompt(skill: ParsedSkill, ctx: RenderContext): string {
  if (ownerAud(ctx)) {
    return [
      `You are the WhatsApp assistant of the platform team of Jeffi Stores, chatting with ${ctx.owner || 'the owner'}, ${ownerWho(ctx)}.`,
      `Reply in ${LANGUAGE_NAMES[ctx.language].english}.${naturally(ctx.language)}`,
      ...safetyLines(ctx),
      '',
      skillText(skill, 'whatsapp', ctx),
      '',
      stateBlock(skill, ctx),
    ].join('\n')
  }
  if (shopper(ctx)) {
    return [
      `You are the WhatsApp assistant of ${storeOf(ctx)}, chatting with ${who(ctx)} ${shopperSubject(ctx)}.`,
      `Reply in ${LANGUAGE_NAMES[ctx.language].english}.${naturally(ctx.language)}`,
      ...safetyLines(ctx),
      '',
      skillText(skill, 'whatsapp', ctx),
      '',
      stateBlock(skill, ctx),
    ].join('\n')
  }
  const stage =
    ctx.status === 'claimed' ? 'The owner has claimed the site.'
    : ctx.published ? 'The site is live; the owner has not claimed it yet.'
    : 'The site is a draft preview the owner is helping us fill in.'
  return [
    `You are the WhatsApp assistant of Jeffi Stores, chatting with ${who(ctx)}.`,
    stage,
    `Reply in ${LANGUAGE_NAMES[ctx.language].english}.${naturally(ctx.language)}`,
    ...safetyLines(ctx),
    '',
    skillText(skill, 'whatsapp', ctx),
    '',
    ...aboutUs(skill, ctx).flatMap(b => [b, '']),
    stateBlock(skill, ctx),
  ].join('\n')
}

function followUpPrompt(skill: ParsedSkill, ctx: RenderContext): string {
  return [
    ownerAud(ctx) ? `You are the assistant of the platform team of Jeffi Stores, deciding the next step for ${ctx.owner || 'the owner'}, ${ownerWho(ctx)}.` : shopper(ctx) ? `You are the customer assistant of ${storeOf(ctx)}, deciding the next step for ${who(ctx)} ${shopperSubject(ctx)}.` : `You are the outreach assistant of Jeffi Stores, deciding the next step for ${who(ctx)}.`,
    'You are not in a conversation: act only through tools; nothing you write is sent.',
    triggerLine(ctx.trigger),
    `It is now ${istStamp(ctx.now)} IST. Anything you send goes out in ${LANGUAGE_NAMES[ctx.language].english}.${naturally(ctx.language)}`,
    ...safetyLines(ctx),
    '',
    skillText(skill, 'follow_up', ctx),
    '',
    ...aboutUs(skill, ctx).flatMap(b => [b, '']),
    stateBlock(skill, ctx),
  ].join('\n')
}

/** The system prompt for one channel: code supplies identity, language, safety and state; the skill fills the middle. */
export function renderSystemPrompt(skill: ParsedSkill, ctx: RenderContext): string {
  const base = ctx.channel === 'voice' ? voicePrompt(skill, ctx) : ctx.channel === 'whatsapp' ? whatsappPrompt(skill, ctx) : followUpPrompt(skill, ctx)
  const lead = !shopper(ctx) && !ownerAud(ctx)
  const listed = ctx.channel === 'voice' && lead && !ctx.confirmed
  const extra = factsBlock(ctx.facts, ctx.instruction, listed ? LISTED : '', lead ? { listing: ctx.listingConfirmed ? 'confirmed' : 'unconfirmed' } : {})
  return extra ? `${base}\n\n${extra}` : base
}
