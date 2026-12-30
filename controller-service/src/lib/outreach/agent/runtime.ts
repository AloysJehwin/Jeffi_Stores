import { randomUUID } from 'crypto'
import { resolveRecipientLocale } from '@jeffi/i18n'
import { outreachPool } from '../db'
import { onDndList } from '../dnd-checked'
import { recordEvent } from '../events'
import { readBrief, siteLanguage } from '../build/brief'
import { designOf, readBuild } from '../build/state'
import { nameOf, saidBrief } from '../lead-facts'
import { getProgramState } from '../program-state'
import { isTestNumber, mayReach } from '../reach'
import { getProgram } from '../programs/_registry'
import { asLanguage, greeting, LINES, opensWithOffer, shopperGreeting, withRecordingNotice } from '../prompt'
import { cutOffCall, hadAnsweredCall, loadCallContext, MAX_DURATION_S, previewLinkSent, readVoiceSettings, SILENCE_S, type CallSession } from '../session'
import { InvalidTransitionError, transition } from '../state'
import { isSuppressed } from '../suppress'
import type { OutreachCall, OutreachContact, OutreachLanguage } from '../types'
import { VoiceServiceError, voiceServiceUrl } from '../voice-client'
import { appendCallLog, dialFailureLine, dialingLine, linkCallToStep, type CallLink } from '../workflows/call-log'
import { sendOutreachText, windowOpen } from '../whatsapp'
import { callCounts, inCallingWindow, nextWindowTime, place } from '../worker'
import { allowedTools, llmSchemas } from './catalog'
import { CONSENT_REFUSALS, nodeTakesConsent, takesConsent, withConsent, withConsentArgs } from './consent'
import { agentCallQuota, deniesBeingAi, istDayStart, turnBudget } from './guards'
import { invokeTool } from './invoke'
import { cancelJob, completeJob, failJob, jobOfCall, jobOfRun, liveJobOf, phoneBusy, setJobStatus, SHOWCASE_PROGRAM, toJob } from './jobs'
import { effectiveLimits, UNLIMITED_LIMITS } from './limits'
import { getAgentModel } from './model'
import * as runs from './runs'
import { isPublished, previewSentAt, RECENT_LINK_MS, siteLinkSent, siteLive, siteOf, testSince } from './site-state'
import { callLanguage, personaNameFor, renderSystemPrompt, STORE_NAME } from './skill/render'
import { loadJobSkill, loadRunSkill, resolveSkillForContact } from './skill/store'
import { passOnPromisedQuestions } from './promised'
import { callSlots } from './slots'
import { shopperConsent } from './store/consent'
import type { AgentAttachment, AgentLimits, AgentModelRequest, AgentRunRow, AgentTaskRow, AgentTrigger, JobContext, JobRow, LlmToolSchema, RenderContext, ResolvedSkill, ToolContext, ToolMeta } from './types'
import { fallbackLine, OPT_OUT_CONFIRMATION, transcript } from './wa-lines'

// The outreach agent's runtime (infra/docs/plans/OUTREACH_AGENT_SKILLS.md §3): which skill a contact runs, the voice session
// from it, the WhatsApp / follow-up turn loop on the gateway model, the scheduler for the agent's own tasks, and the
// first-touch plan the dialler asks for. inbound.ts, call-events.ts and the cron call in here; this file never
// imports them (worker.ts reaches it through a dynamic import).

const MAX_ITERATIONS = 4
const WA_ACTOR = 'outreach:whatsapp'
const AGENT_ACTOR = 'outreach:agent'
const ENGAGED = new Set(['interested', 'building', 'preview_sent', 'published'])
const UNANSWERED = new Set(['no_answer', 'busy', 'voicemail', 'error'])
const RETRY_MS = 10 * 60_000
const JOB_RETRY_MS = 2 * 3600_000
const JOB_DEFER_MS = 15 * 60_000

const log = (msg: string, e: unknown) => console.error(`[outreach] ${msg}`, e instanceof Error ? e.message : e)

/** What a person told us, and the language they chose for their website. */
const knownBrief = (c: OutreachContact) => {
  const language = siteLanguage(readBrief(c.extra))
  return { ...saidBrief(c), ...(language ? { language } : {}) }
}

async function freshContact(id: string): Promise<OutreachContact | null> {
  const r = await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

async function stopped(c: Pick<OutreachContact, 'status' | 'opted_out_at' | 'phone'>): Promise<boolean> {
  return !!c.opted_out_at || c.status === 'opted_out' || c.status === 'suppressed' || (await isSuppressed(c.phone))
}

/** Where a contact's program settings (window, caps, test numbers) live: shopper contacts use the Showcase program's. */
export const settingsProgram = (contact: Pick<OutreachContact, 'program'>): string => (getProgram(contact.program) ? contact.program : SHOWCASE_PROGRAM)

/** Shopper and store-owner contacts run their live job's agent (no Showcase lead run). */
const isTaskContact = (c: Pick<OutreachContact, 'kind'>): boolean => c.kind === 'shopper' || c.kind === 'owner'

/** A shopper contact runs its live job's agent; the job's latest run stands in when the job just ended (a late tool call). */
async function shopperRun(contact: OutreachContact): Promise<{ run: AgentRunRow; skill: ResolvedSkill; job: JobRow | null }> {
  const job = await liveJobOf(contact.id)
  if (job) {
    const skill = await loadJobSkill(job)
    if (!skill) throw new Error(`The agent of job ${job.id} no longer exists`)
    const run = await runs.createRun({ contactId: contact.id, skillVersionId: skill.versionId, skillRef: skill.ref, jobId: job.id })
    return { run, skill: run.skill_ref === skill.ref ? skill : await loadRunSkill(run), job: (await jobOfRun(run)) ?? job }
  }
  const last = (await outreachPool().query(`SELECT * FROM outreach_agent_runs WHERE contact_id = $1 ORDER BY started_at DESC LIMIT 1`, [contact.id])).rows[0] as AgentRunRow | undefined
  if (!last) throw new Error(`No job for shopper contact ${contact.id}`)
  return { run: last, skill: await loadRunSkill(last), job: await jobOfRun(last) }
}

/** The contact's open run, the skill it pinned and its job (task agents); a new run resolves and pins the skill now. */
export async function ensureRun(contact: OutreachContact, now: Date = new Date()): Promise<{ run: AgentRunRow; skill: ResolvedSkill; job: JobRow | null }> {
  void now
  const open = await runs.getOpenRun(contact.id)
  if (open) return { run: open, skill: await loadRunSkill(open), job: await jobOfRun(open) }
  if (isTaskContact(contact)) return shopperRun(contact)
  const skill = await resolveSkillForContact(contact)
  const run = await runs.createRun({ contactId: contact.id, skillVersionId: skill.versionId, skillRef: skill.ref })
  // Another process may have opened the run first with a different skill.
  return { run, skill: run.skill_ref === skill.ref ? skill : await loadRunSkill(run), job: null }
}

/** The language the workflow asked for on this job; it applies when the contact has none of their own. */
const jobLanguage = (job: JobRow | null): string | undefined => (job?.context as Partial<JobContext> | undefined)?.language

// ---- voice ----

export interface VoiceAgentContext {
  call: OutreachCall
  contact: OutreachContact
  run: AgentRunRow
  skill: ResolvedSkill
  job: JobRow | null
  limits: AgentLimits
  unlimited?: boolean
  language: OutreachLanguage
}

/** A call keeps its job's run once the outcome has closed both: it goes on when they speak over the goodbye. */
async function runOfCall(callId: string): Promise<{ run: AgentRunRow; skill: ResolvedSkill; job: JobRow } | null> {
  const job = await jobOfCall(callId)
  const run = job ? await runs.getJobRun(job.id) : null
  return job && run ? { run, skill: await loadRunSkill(run), job } : null
}

export async function voiceAgentContext(callId: string, now: Date = new Date()): Promise<VoiceAgentContext | null> {
  const ctx = await loadCallContext(callId)
  if (!ctx) return null
  const { run, skill, job } = (await runOfCall(callId)) ?? (await ensureRun(ctx.contact, now))
  const unlimited = isTestJob(job)
  return {
    call: ctx.call,
    contact: ctx.contact,
    run,
    skill,
    job,
    limits: unlimited ? UNLIMITED_LIMITS : effectiveLimits(skill.skill.meta.limits),
    ...(unlimited ? { unlimited } : {}),
    language: callLanguage(skill.skill, ctx.call.language ?? ctx.contact.language, jobLanguage(job)),
  }
}

/** A job a workflow runs for one of its test numbers. */
const isTestJob = (job: Pick<JobRow, 'context'> | null | undefined): boolean => (job?.context as Partial<JobContext> | undefined)?.testRecipient === true

/** The extra render context of a task-agent job (none for a Showcase lead, so its prompt stays as it was). */
const taskContext = (skill: ResolvedSkill, job: JobRow | null): Pick<RenderContext, 'audience' | 'inputs' | 'refs'> =>
  job ? { audience: skill.skill.meta.audience, inputs: job.inputs, refs: job.refs } : {}

/** The place facts the prompt lists on their own (on file, or as they said them), out of a lead's other facts. */
const withoutPlace = (facts: Record<string, string | number | boolean>) => Object.fromEntries(Object.entries(facts).filter(([k]) => !['address', 'hours', 'opening_hours'].includes(k)))

const LINK_STATES: ReadonlySet<string> = new Set(['preview_sent', 'published', 'claimed'])
/**
 * Where their site stands, for the prompt: what has happened, so a call starts from it. A draft whose link never reached
 * them (the send failed) is told as such: the agent may send it again. A test run counts its own links, but a link they
 * got a little while ago in another one is still one they remember.
 */
async function siteState(ctx: Pick<ToolContext, 'contact' | 'job' | 'unlimited'>, now: Date): Promise<Pick<RenderContext, 'previewStarted' | 'previewSent' | 'published' | 'linkSentAt' | 'liveAsked' | 'design' | 'noLogo'>> {
  const c = ctx.contact
  if (!c.showcase_site_id) return { previewStarted: false, previewSent: false, published: isPublished(c) }
  const site = await siteOf(c)
  const [sent, published, sentAt] = await Promise.all([testSince(ctx) ? siteLinkSent(ctx, site) : LINK_STATES.has(c.status) || previewLinkSent(c.id), siteLive(ctx, site), previewSentAt(c.id).catch(() => null)])
  const recent = !!sentAt && now.getTime() - sentAt.getTime() < RECENT_LINK_MS
  const b = readBuild(c.extra)
  return {
    previewStarted: true,
    previewSent: sent || recent,
    published,
    ...(sentAt && (sent || recent) ? { linkSentAt: sentAt.toISOString() } : {}),
    ...(b.publishWhenReady && !published ? { liveAsked: true } : {}),
    design: designOf(b, now.getTime()),
    ...(site?.business && !site.business.logo ? { noLogo: true } : {}),
  }
}

const asSchema = (t: LlmToolSchema, m?: ToolMeta): LlmToolSchema => ({ ...t, ...(m?.timeoutS ? { timeoutS: m.timeoutS } : {}), ...(m?.filler ? { filler: m.filler } : {}), ...(typeof m?.cancelOnInterrupt === 'boolean' ? { cancelOnInterrupt: m.cancelOnInterrupt } : {}), ...(m?.background ? { background: true } : m?.quiet ? { quiet: true } : {}) })

/** The attached tools of a workflow call: the always-on tools, the attached catalog tools (and setOutcome when exits are outcomes), then the canvas-built ones. */
export function attachmentTools(a: AgentAttachment): LlmToolSchema[] {
  const builtin = withConsentArgs(llmSchemas(allowedTools('voice', [...a.tools, ...(a.outcomes?.length ? ['setOutcome'] : [])]), 'voice')).map(t => asSchema(t, a.meta[t.name]))
  const custom = a.custom.map(c => {
    const schema: LlmToolSchema = { name: c.name, description: c.description, input_schema: c.inputSchema }
    return asSchema(nodeTakesConsent(c) ? withConsent(schema) : schema, a.meta[c.name])
  })
  return [...builtin, ...custom]
}

/** Tells the model which outcome codes it may record. */
export const outcomesLine = (outcomes: readonly string[]): string => `When the call is done, record how it went with setOutcome, using exactly one of these outcome codes: ${outcomes.join(', ')}.`

/** What voice-service needs to run one call: the skill's prompt, tools and persona; the greeting stays in code. */
export async function buildVoiceSession(callId: string, now: Date = new Date()): Promise<CallSession | null> {
  const ctx = await voiceAgentContext(callId, now)
  if (!ctx) return null
  const { call, contact, skill, job } = ctx
  const slots = callSlots(job, contact)
  const attached = (job?.context as Partial<JobContext> | undefined)?.agent
  const speech = (job?.context as Partial<JobContext> | undefined)?.speech
  const engine = (job?.context as Partial<JobContext> | undefined)?.voiceEngine
  const { language } = ctx
  const shopper = (skill.skill.meta.audience === 'shopper' || skill.skill.meta.audience === 'owner') && !!job
  // An AI Agent with memory "none" starts every call fresh: no brief of earlier calls, no "continuing".
  const fresh = attached?.memory === 'none'
  const [{ settings }, testNumbers, known, continuing, site, cutOff] = await Promise.all([
    readVoiceSettings(),
    getProgramState(settingsProgram(contact)).then(s => s.test_numbers ?? [], () => [] as string[]),
    shopper || fresh ? {} : knownBrief(contact),
    fresh ? Promise.resolve(false) : hadAnsweredCall(contact.id, call.id),
    siteState(ctx, now),
    fresh ? Promise.resolve(null) : cutOffCall(contact.id, call.id, now).catch(() => null),
  ])
  const personaName = personaNameFor(skill.skill, language)
  const consentWhatsApp = !!contact.consent_whatsapp_at
  const called = call.direction === 'inbound'
  const tools = attached ? attachmentTools(attached) : withConsentArgs(llmSchemas(allowedTools('voice', skill.skill.meta.tools.voice), 'voice'))
  return {
    language,
    persona: { name: personaName, voiceId: speech?.tts?.voice || (settings.sarvam.voices[language] ?? '') },
    systemPrompt: renderSystemPrompt(skill.skill, {
      channel: 'voice',
      language,
      personaName,
      business: slots.business,
      owner: slots.owner,
      category: slots.category,
      city: slots.city,
      confirmed: slots.confirmed,
      listingConfirmed: slots.listingConfirmed,
      status: contact.status,
      now,
      continuing,
      ...(cutOff ? { cutOff: { minutesAgo: cutOff.minutesAgo, lastTurns: cutOff.lastTurns } } : {}),
      called,
      consentWhatsApp,
      ...site,
      known,
      ...(shopper ? {} : { onFile: slots.onFile, missing: slots.missing }),
      tools: tools.map(t => t.name),
      consentTools: tools.filter(takesConsent).map(t => t.name),
      scriptVersion: skill.ref,
      ...taskContext(skill, job),
      facts: shopper ? slots.facts : withoutPlace(slots.facts),
      source: contact.source,
      aboutUs: attached?.aboutUs,
      instruction: attached?.outcomes?.length ? [slots.instruction, outcomesLine(attached.outcomes)].filter(Boolean).join('\n') : slots.instruction,
    }),
    // Nothing is recorded before the greeting, so an agent's own one announces the recording too.
    greeting: attached?.greeting ? withRecordingNotice(attached.greeting, language, attached.announced) : shopper
      ? shopperGreeting({ language, personaName, store: STORE_NAME, name: slots.owner?.trim().split(/\s+/)[0] ?? null, continuing, now })
      : greeting({ language, personaName, business: slots.business, owner: slots.owner, continuing, called, cutOff: !!cutOff, opening: opensWithOffer(skill.skill.meta.opening, skill.skill.meta.name, contact.kind), sent: site.previewSent === true }),
    tools,
    ...(attached ? { maxToolCallsPerTurn: attached.maxToolCallsPerTurn } : {}),
    ...(speech ? { speech } : {}),
    ...(attached?.llm ? { llm: attached.llm } : {}),
    ...(engine?.kind === 'gemini_live' ? { voiceEngine: engine } : {}),
    maxDurationS: MAX_DURATION_S,
    silenceS: SILENCE_S,
    // voice-service's default apology promises a WhatsApp message; only make that promise with consent.
    apology: consentWhatsApp ? LINES[language].apologyWhatsApp : LINES[language].apologyCallBack,
    consentWhatsApp,
    testNumbers,
    scriptVersion: skill.ref,
    skillRef: skill.ref,
  }
}

// ---- WhatsApp and follow-up turns ----

export type AgentTurnResult = { action: 'replied' | 'no_reply' | 'fallback' | 'paused' | 'budget' | 'opted_out'; reply?: string; tools: string[]; confirmed?: boolean }

function triggerText(t: AgentTrigger): string {
  switch (t.kind) {
    case 'follow_up':
      return `A scheduled follow-up fired${t.reason ? ` (${t.reason})` : ''}.${t.instruction ? ` Your note to yourself: ${t.instruction}` : ''}`
    case 'call_ended':
      return `The call just ended${t.outcome ? ` with outcome ${t.outcome}` : ''}.${t.summary ? ` Summary: ${t.summary}` : ''}`
    case 'call_unanswered':
      return `Your call was not answered (${t.status}).`
    default:
      return 'The contact sent a message.'
  }
}

/** One turn of the agent outside a live call: a WhatsApp reply, or a follow-up decision made through tools only. */
export async function runAgentTurn(input: { contact: OutreachContact; channel: 'whatsapp' | 'follow_up'; trigger: AgentTrigger; language?: OutreachLanguage; now?: Date }): Promise<AgentTurnResult> {
  const { contact, channel, trigger } = input
  const now = input.now ?? new Date()
  const wa = channel === 'whatsapp'
  const actor = wa ? WA_ACTOR : AGENT_ACTOR
  const { run, skill, job } = await ensureRun(contact, now)
  const lang = input.language ?? asLanguage(resolveRecipientLocale({ preferred: contact.language, storeDefault: jobLanguage(job) }))

  if (run.status === 'handed_off' || contact.handoff_at) {
    await recordEvent(contact.id, 'agent_paused', { actor, data: { runId: run.id, channel, reason: contact.handoff_reason ?? 'handed_off' } })
    return { action: 'paused', tools: [] }
  }
  if (await stopped(contact)) return { action: 'opted_out', tools: [], confirmed: false }

  const limits = isTestJob(job) ? UNLIMITED_LIMITS : effectiveLimits(skill.skill.meta.limits)
  const handOffWith = async (reason: string): Promise<void> => {
    await runs.handOff({ contactId: contact.id, reason, channel, actor, now })
    if (wa) await sendOutreachText(contact.id, fallbackLine(lang), { actor }, now)
  }
  const budget = await turnBudget(contact, limits, now)
  if (budget) {
    await handOffWith(budget)
    return { action: 'budget', tools: [] }
  }
  if (!skill.skill.sections[channel]) {
    if (!wa) return { action: 'no_reply', tools: [] }
    await handOffWith('no_whatsapp_section')
    return { action: 'budget', tools: [] }
  }

  const meta = skill.skill.meta
  const personaName = personaNameFor(skill.skill, lang)
  const known = job ? {} : knownBrief(contact)
  const { onFile, missing } = job ? { onFile: undefined, missing: undefined } : callSlots(null, contact)
  const [continuing, site] = await Promise.all([hadAnsweredCall(contact.id), siteState({ contact, job, unlimited: isTestJob(job) }, now)])
  const system = renderSystemPrompt(skill.skill, {
    channel,
    language: lang,
    personaName,
    business: nameOf(contact),
    owner: contact.owner_name,
    category: contact.category,
    city: contact.city,
    status: contact.status,
    now,
    continuing,
    consentWhatsApp: !!contact.consent_whatsapp_at,
    ...site,
    known,
    onFile,
    missing,
    scriptVersion: skill.ref,
    trigger,
    windowOpen: windowOpen(contact, now),
    source: contact.source,
    ...taskContext(skill, job),
  })

  const messages: AgentModelRequest['messages'] = await transcript(contact.id)
  if (!wa) {
    const note = `${triggerText(trigger)} Decide the next step through tools. Anything you write is not sent.`
    const last = messages[messages.length - 1]
    if (last && last.role === 'user') last.content += `\n\n${note}`
    else messages.push({ role: 'user', content: note })
  }

  const schemas = llmSchemas(allowedTools(channel, meta.tools[channel]), channel)
  const model = getAgentModel()
  const used: string[] = []
  let text = ''
  try {
    for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
      const last = iter === MAX_ITERATIONS - 1
      const r = await model({ system, messages, tools: last ? [] : schemas, channel, contactId: contact.id })
      await recordEvent(contact.id, 'agent_turn', { actor, data: { runId: run.id, channel, costPaise: r.costPaise } })
      await runs.recordTurn(run.id, channel, r.costPaise, now)
      if (!r.toolCalls?.length || last) {
        text = r.content ?? ''
        break
      }
      const calls = r.toolCalls.map((tc, i) => ({ ...tc, id: tc.id || `call_${iter}_${i}`, arguments: tc.arguments ?? {} }))
      messages.push({ role: 'assistant', content: r.content || '', tool_calls: calls, providerState: r.providerState })
      for (const tc of calls) {
        used.push(tc.name)
        const out = await invokeTool({
          channel,
          job,
          contact: (await freshContact(contact.id)) ?? contact,
          call: null,
          run,
          language: lang,
          now,
          actor,
          limits,
          ...(isTestJob(job) ? { unlimited: true } : {}),
          scriptVersion: skill.ref,
          name: tc.name,
          args: tc.arguments,
          allowed: meta.tools[channel],
        })
        const { ok, data, error } = out
        messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify({ ok, ...(data ?? {}), ...(error ? { error } : {}) }).slice(0, 4000) })
        if (tc.name === 'optOut' && data?.optedOut) {
          let confirmed = false
          if (wa) confirmed = (await sendOutreachText(contact.id, OPT_OUT_CONFIRMATION[lang], { actor, optOutConfirmation: true }, now)).ok
          return { action: 'opted_out', tools: used, confirmed }
        }
      }
    }
  } catch (e) {
    log('assistant failed', e)
    await recordEvent(contact.id, 'whatsapp_assistant_failed', { actor, data: { error: e instanceof Error ? e.message : String(e), tools: used, channel } }).catch(() => {})
    if (!wa) return { action: 'fallback', tools: used }
    const reply = fallbackLine(lang)
    await sendOutreachText(contact.id, reply, { actor }, now)
    return { action: 'fallback', reply, tools: used }
  }

  let reply = text.trim()
  if (!wa) {
    if (reply) await recordEvent(contact.id, 'agent_follow_up', { actor, data: { runId: run.id, excerpt: reply.slice(0, 200), tools: used } })
    return { action: 'no_reply', tools: used }
  }
  if (!reply) return { action: 'no_reply', tools: used }
  if (deniesBeingAi(reply)) {
    await recordEvent(contact.id, 'ai_denial_blocked', { actor, data: { runId: run.id, excerpt: reply.slice(0, 200) } })
    reply = LINES[lang].aiAnswer
  }
  await sendOutreachText(contact.id, reply, { actor }, now)
  return { action: 'replied', reply, tools: used }
}

// ---- after a call ----

/**
 * The call's last startPreview sent no link (no consent, the send refused or failed, the tool failed) and none reached them
 * on this call: logged as preview_pending with the reason, for the workflow's link step, the follow-up turn and the team.
 */
export async function notePendingPreview(callId: string, contactId: string): Promise<boolean> {
  // A canvas tool leaves a row of its own behind the tool's, without what came of it.
  const r = await outreachPool().query(
    `SELECT data FROM outreach_events WHERE contact_id = $1 AND call_id = $2 AND kind = 'tool_call' AND data->>'tool' = 'startPreview'
      ORDER BY data->'detail' IS NULL, created_at DESC LIMIT 1`,
    [contactId, callId]
  )
  const last = r.rows[0]?.data as { ok?: boolean; error?: string; detail?: { messageId?: string; alreadySent?: boolean; whatsapp?: string; error?: string; siteId?: string } } | undefined
  // To someone who said no to WhatsApp on this call nothing is owed when they have an earlier link.
  const since = CONSENT_REFUSALS.has(last?.error ?? '') ? null : callId
  if (!last || (last.ok && (last.detail?.messageId || last.detail?.alreadySent)) || (await previewLinkSent(contactId, since))) return false
  const d = last.detail
  await recordEvent(contactId, 'preview_pending', { callId, actor: AGENT_ACTOR, data: { reason: last.error ?? d?.whatsapp ?? 'not_sent', ...(d?.error ? { error: d.error } : {}), siteId: d?.siteId ?? null } })
  return true
}

/** An engaged contact whose skill has a Follow-up section gets a follow-up turn once a call ends. Never throws. */
export async function onCallEnded(callId: string, type: string, now: Date = new Date()): Promise<void> {
  try {
    const pool = outreachPool()
    const c = await pool.query(`SELECT id, contact_id, answered_at FROM outreach_calls WHERE id = $1`, [callId])
    const call = c.rows[0] as { id: string; contact_id: string; answered_at: string | null } | undefined
    if (!call) return
    if (call.answered_at) await notePendingPreview(call.id, call.contact_id).catch(e => log('pending preview not noted', e))
    // A promise to ask the team is kept: what they asked goes to the team if the agent did not send it.
    if (call.answered_at) await passOnPromisedQuestions(call.id).catch(e => log('promised questions not passed on', e))
    const contact = await freshContact(call.contact_id)
    if (contact) {
      const [open, own] = await Promise.all([runs.getOpenRun(contact.id), jobOfCall(call.id)])
      // A workflow's call: its node closes the job and the workflow decides what follows (retry, call-back, WhatsApp), so no
      // second retry, follow-up task or queued job starts here. By the call, since its outcome has already closed the run.
      if ((own ?? (await jobOfRun(open)))?.source_ref?.startsWith('workflow:')) return
      // Its job is closed and the next one has the contact: this call's end is not about that one.
      if (own && open?.job_id && open.job_id !== own.id) return
      if (isTaskContact(contact) && open?.job_id) return await onJobCallEnded(call, type, contact, open, now)
    }
    if (!contact || !ENGAGED.has(contact.status) || contact.handoff_at || (await stopped(contact))) return
    const run = await runs.getOpenRun(contact.id)
    if (!run || run.status !== 'active') return
    const skill = await loadRunSkill(run)
    if (!skill.skill.sections.follow_up) return
    let reason: string | null = null
    if (type === 'ended' && call.answered_at) reason = 'call_ended'
    else if (UNANSWERED.has(type) && !call.answered_at) {
      const agent = await pool.query(`SELECT 1 FROM outreach_events WHERE contact_id = $1 AND kind = 'agent_call' AND call_id = $2 LIMIT 1`, [contact.id, callId])
      if (agent.rows.length) reason = 'call_unanswered'
    }
    if (!reason) return
    await runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'whatsapp_turn', dueAt: now, reason, instruction: `callId=${callId}`, createdBy: AGENT_ACTOR })
  } catch (e) {
    log('onCallEnded failed', e)
  }
}

/** A call of a task-agent job ended: retry an unanswered one, then the Follow-up section, then fail; an answered one the agent did not close waits for its follow-up or ends. */
async function onJobCallEnded(call: { id: string; answered_at: string | null }, type: string, contact: OutreachContact, run: AgentRunRow, now: Date): Promise<void> {
  const job = await jobOfRun(run)
  if (!job || job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'handed_off') return
  if (contact.handoff_at || (await stopped(contact))) return
  const skill = await loadRunSkill(run)
  const limits = isTestJob(job) ? UNLIMITED_LIMITS : effectiveLimits(skill.skill.meta.limits)
  const followUp = (reason: 'call_ended' | 'call_unanswered') =>
    runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'whatsapp_turn', dueAt: now, reason, instruction: `callId=${call.id}`, createdBy: AGENT_ACTOR })
  if (UNANSWERED.has(type) && !call.answered_at) {
    if (job.attempts < limits.maxCallAttempts) {
      // Back in the queue for another try; the run ends so another job could use the phone meanwhile.
      await outreachPool().query(`UPDATE outreach_agent_runs SET status = 'stopped', updated_at = $2, ended_at = $2 WHERE id = $1 AND status = 'active'`, [run.id, now])
      await setJobStatus(job.id, 'queued', { dueAt: new Date(now.getTime() + JOB_RETRY_MS), now })
    } else if (skill.skill.sections.follow_up) {
      await followUp('call_unanswered')
      await setJobStatus(job.id, 'waiting', { now })
    } else await failJob(job.id, 'unreachable', 'call_unanswered', now)
    return
  }
  if (type !== 'ended' || !call.answered_at) return
  // Answered and ended without setOutcome: a pending callback or follow-up keeps the job waiting, otherwise it ends here.
  if ((await runs.pendingTaskCount(contact.id)) > 0) await setJobStatus(job.id, 'waiting', { now })
  else if (skill.skill.sections.follow_up) {
    await followUp('call_ended')
    await setJobStatus(job.id, 'waiting', { now })
  } else await completeJob(job.id, 'no_outcome', { actor: AGENT_ACTOR, now })
}

// ---- the agent's own tasks ----

const CALL_ID = /callId=([0-9a-f-]{36})/i

/** What woke the task. After a call it carries that call's language, so the follow-up goes on in it. */
async function triggerFor(task: AgentTaskRow): Promise<{ trigger: AgentTrigger; language?: OutreachLanguage }> {
  const fallback: { trigger: AgentTrigger; language?: OutreachLanguage } = { trigger: { kind: 'follow_up', taskId: task.id, reason: task.reason, instruction: task.instruction } }
  const callId = task.instruction?.match(CALL_ID)?.[1]
  if ((task.reason !== 'call_ended' && task.reason !== 'call_unanswered') || !callId) return fallback
  const r = await outreachPool().query(`SELECT id, status, outcome, summary, language FROM outreach_calls WHERE id = $1`, [callId])
  const call = r.rows[0] as { id: string; status: string; outcome: string | null; summary: string | null; language: string | null } | undefined
  if (!call) return fallback
  const trigger: AgentTrigger = task.reason === 'call_ended'
    ? { kind: 'call_ended', callId, outcome: call.outcome, summary: call.summary }
    : { kind: 'call_unanswered', callId, status: call.status }
  return { trigger, language: call.language ? asLanguage(call.language) : undefined }
}

/** detail: what a hold names beyond its reason (the settings voice-service says are missing). */
export type DialAgentResult = { callId: string } | { reschedule: Date; reason: string; detail?: string } | { fail: string }

type DialFor = { kind: 'task'; task: Pick<AgentTaskRow, 'id'> } | { kind: 'job'; job: Pick<JobRow, 'id' | 'context'> }

/** An advertising call: a promotional agent, or any agent that calls leads (the Showcase offer is a sales call). */
export const advertises = (meta: { purpose: string; audience: string }): boolean => meta.purpose === 'promotional' || meta.audience === 'lead'

/** Calls this contact has had today (IST), whoever placed them. */
async function callsToday(contactId: string, now: Date): Promise<number> {
  const r = await outreachPool().query(`SELECT count(*)::int AS n FROM outreach_calls WHERE contact_id = $1 AND created_at >= $2`, [contactId, istDayStart(now)])
  return Number(r.rows[0]?.n ?? 0)
}

async function dialFor(contact: OutreachContact, what: DialFor, now: Date, link?: CallLink, opts?: { unlimited?: boolean }): Promise<DialAgentResult> {
  if (!voiceServiceUrl()) return { reschedule: new Date(now.getTime() + 30 * 60_000), reason: 'voice_not_configured' }
  const unlimited = !!opts?.unlimited || (what.kind === 'job' && isTestJob(what.job))
  const state = await getProgramState(settingsProgram(contact)).catch(() => null)
  if (!unlimited) {
    if (!state || !mayReach(state, contact.phone)) return { fail: 'program_disabled' }
    if (!inCallingWindow(now, state) && !isTestNumber(state, contact.phone)) return { reschedule: nextWindowTime(now, state), reason: 'outside_window' }
    if (await onDndList(contact)) return { fail: 'dnd' }
    if (contact.status === 'suppressed' || (await isSuppressed(contact.phone))) return { fail: 'suppressed' }
  }
  const { provider, settings } = await readVoiceSettings()
  const testMode = provider === 'twilio_test'
  if (!unlimited && testMode && !(state?.test_numbers ?? []).includes(contact.phone)) return { fail: 'not_test_number' }
  const { skill, job } = await ensureRun(contact, now)
  // An advertising call needs a checked-clear DND status, as "Call now" asks: until a look-up marks a number clear, it is not
  // called. Test numbers are exempt.
  if (!unlimited && advertises(skill.skill.meta) && contact.dnd_status !== 'clear' && !(state && isTestNumber(state, contact.phone))) return { fail: 'dnd_unchecked' }
  const limits = unlimited ? UNLIMITED_LIMITS : effectiveLimits(skill.skill.meta.limits)
  // A job's first calls are counted by the job's attempts; only the agent's own scheduled calls use the lifetime quota.
  // Test numbers skip the per-day cap, as they skip the calling window.
  const overToday = !unlimited && !!state && !isTestNumber(state, contact.phone) && (await callsToday(contact.id, now)) >= limits.maxAgentCallsPerDay
  // A workflow's call over today's cap waits for tomorrow's window: a booked call-back or a redial is held, not lost.
  if (what.kind === 'job' && link && overToday && state) return { reschedule: nextWindowTime(new Date(istDayStart(now).getTime() + 86_400_000), state), reason: 'call_limit' }
  const quota = unlimited ? null : what.kind === 'task' ? await agentCallQuota(contact.id, limits, now) : overToday ? 'call_limit' : null
  if (quota) return { fail: quota }
  if (!unlimited && state) {
    const { today, active } = await callCounts(contact.program, now)
    if (state.daily_cap - today <= 0) return { reschedule: new Date(now.getTime() + RETRY_MS), reason: 'daily_cap' }
    if (state.concurrency - active <= 0) return { reschedule: new Date(now.getTime() + RETRY_MS), reason: 'concurrency' }
  }
  const pool = outreachPool()
  const live = await pool.query(`SELECT 1 FROM outreach_calls WHERE contact_id = $1 AND ended_at IS NULL LIMIT 1`, [contact.id])
  if (live.rows.length) return { reschedule: new Date(now.getTime() + RETRY_MS), reason: 'call_in_progress' }

  const language = callLanguage(skill.skill, contact.language, jobLanguage(job))
  const callId = randomUUID()
  await pool.query(`INSERT INTO outreach_calls (id, contact_id, provider, language, status) VALUES ($1, $2, $3, $4, 'queued')`, [callId, contact.id, provider, language])
  await pool.query(`UPDATE outreach_contacts SET last_call_id = $2, updated_at = now() WHERE id = $1`, [contact.id, callId])
  // A task call is an 'agent_call' (counted by the quota); a job's call is a 'job_call'.
  await recordEvent(contact.id, what.kind === 'task' ? 'agent_call' : 'job_call', { callId, actor: AGENT_ACTOR, data: what.kind === 'task' ? { taskId: what.task.id, language, ...(job ? { jobId: job.id } : {}) } : { jobId: what.job.id, language } })
  // Linked before dialling, so the first events already reach the run's log.
  if (link) {
    await linkCallToStep(callId, link)
    await appendCallLog(callId, [dialingLine(callId, contact.phone, provider, language)])
  }
  try {
    await place(contact, callId, { language, actor: AGENT_ACTOR, from: testMode ? settings.twilioTest.from : settings.exotel.callerId, provider, test: testMode }, false)
  } catch (e) {
    if (link) await appendCallLog(callId, [dialFailureLine(callId, e as VoiceServiceError)])
    // place() already marked a refused call failed; an unconfirmed one may still ring and settles through its events.
    if (e instanceof VoiceServiceError && e.refused) {
      // 503 with the settings it lacks: nothing to retry until someone sets them, so the hold says which.
      const missing = e.status === 503 && Array.isArray(e.detail.missing) ? e.detail.missing.filter((m): m is string => typeof m === 'string' && !!m) : []
      if (missing.length) return { reschedule: new Date(now.getTime() + RETRY_MS), reason: 'provider_not_configured', detail: missing.join(', ').slice(0, 200) }
      return { reschedule: new Date(now.getTime() + RETRY_MS), reason: 'dial_failed' }
    }
  }
  return { callId }
}

/** Rings an engaged contact for a task: no status move, no attempt, like the language redial. */
export const dialAgentCall = (contact: OutreachContact, task: AgentTaskRow, now: Date, opts?: { unlimited?: boolean }): Promise<DialAgentResult> => dialFor(contact, { kind: 'task', task }, now, undefined, opts)

/** Rings a contact for a task-agent job that already has its run (a workflow's call node): the same gates as the job runner's first call. */
export const dialJobCall = (contact: OutreachContact, job: JobRow, now: Date, link?: CallLink, opts?: { unlimited?: boolean }): Promise<DialAgentResult> => dialFor(contact, { kind: 'job', job }, now, link, opts)

export interface DueRun {
  claimed: number
  ran: number
  rescheduled: number
  failed: number
  cancelled: number
}

/** The cron's second half: the agent's due tasks, a few at a time. A thrown task is retried in 10 minutes, three tries in all. */
export async function runDueAgentTasks(now: Date = new Date(), limit = 10): Promise<DueRun> {
  const tasks = await runs.claimDueTasks(now, limit)
  const sum: DueRun = { claimed: tasks.length, ran: 0, rescheduled: 0, failed: 0, cancelled: 0 }
  for (const task of tasks) {
    try {
      const contact = await freshContact(task.contact_id)
      if (!contact) {
        await runs.finishTask(task.id, 'failed', { reason: 'no_contact' })
        sum.failed++
        continue
      }
      const run = await runs.getOpenRun(contact.id)
      if (contact.handoff_at || !run || run.status !== 'active' || (await stopped(contact))) {
        await runs.finishTask(task.id, 'cancelled', { reason: contact.handoff_at ? 'handoff' : !run || run.status !== 'active' ? 'no_active_run' : 'opted_out' })
        sum.cancelled++
        continue
      }
      if (task.kind === 'call') {
        // A workflow's test number booked it without a limit, so it is dialled without one.
        const r = await dialAgentCall(contact, task, now, { unlimited: isTestJob(await jobOfRun(run)) })
        if ('callId' in r) {
          await runs.finishTask(task.id, 'done', { callId: r.callId })
          sum.ran++
        } else if ('reschedule' in r) {
          await runs.finishTask(task.id, 'pending', { reason: r.reason }, r.reschedule)
          sum.rescheduled++
        } else {
          await runs.finishTask(task.id, 'failed', { reason: r.fail })
          sum.failed++
        }
        continue
      }
      const { trigger, language } = await triggerFor(task)
      const r = await runAgentTurn({ contact, channel: 'follow_up', trigger, language, now })
      await runs.finishTask(task.id, 'done', { action: r.action, tools: r.tools })
      sum.ran++
    } catch (e) {
      log(`agent task ${task.id} failed`, e)
      if (task.attempts < 3) {
        await runs.finishTask(task.id, 'pending', { error: e instanceof Error ? e.message : String(e) }, new Date(now.getTime() + RETRY_MS)).catch(() => {})
        sum.rescheduled++
      } else {
        await runs.finishTask(task.id, 'failed', { error: e instanceof Error ? e.message : String(e) }).catch(() => {})
        sum.failed++
      }
    }
  }
  return sum
}

// ---- task-agent jobs ----

export interface JobsRun {
  claimed: number
  started: number
  deferred: number
  cancelled: number
  failed: number
}

/** Dial refusals that end the job as cancelled (the person or the program said no), not failed. */
const CANCEL_REASONS = new Set(['dnd', 'dnd_unchecked', 'suppressed', 'program_disabled', 'not_test_number'])

/**
 * Takes a queued, due job for itself: active, unless another job (or an open run) holds the same phone. The phone's
 * advisory lock makes two due jobs for one number start one at a time. 'busy' leaves it queued.
 */
async function claimJob(id: string, now: Date): Promise<JobRow | 'busy' | null> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    const cur = await client.query(
      `SELECT j.id, c.phone FROM outreach_jobs j JOIN outreach_contacts c ON c.id = j.contact_id WHERE j.id = $1 AND j.status = 'queued' AND j.due_at <= $2 FOR UPDATE OF j SKIP LOCKED`,
      [id, now]
    )
    const row = cur.rows[0] as { id: string; phone: string } | undefined
    if (!row) {
      await client.query('ROLLBACK')
      return null
    }
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [row.phone])
    if (await phoneBusy(row.phone, id, client)) {
      await client.query('ROLLBACK')
      return 'busy'
    }
    const up = await client.query(`UPDATE outreach_jobs SET status = 'active', updated_at = $2 WHERE id = $1 RETURNING *`, [id, now])
    await client.query('COMMIT')
    return toJob(up.rows[0])
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Jobs of people who opted out meanwhile are cancelled; a job nothing is working on for a day (no task, no call) fails. */
async function sweepJobs(now: Date, sum: JobsRun): Promise<void> {
  const pool = outreachPool()
  const stopped = await pool.query(
    `SELECT j.id FROM outreach_jobs j JOIN outreach_contacts c ON c.id = j.contact_id
      WHERE j.status IN ('queued', 'active', 'waiting')
        AND (c.opted_out_at IS NOT NULL OR c.status IN ('opted_out', 'suppressed') OR EXISTS (SELECT 1 FROM outreach_suppressions s WHERE s.phone = c.phone))
      LIMIT 50`
  )
  for (const r of stopped.rows as { id: string }[]) {
    await cancelJob(r.id, AGENT_ACTOR, 'opted_out', now)
    sum.cancelled++
  }
  const stale = await pool.query(
    `SELECT j.id FROM outreach_jobs j
      WHERE j.status IN ('active', 'waiting') AND j.updated_at < $1
        AND NOT EXISTS (SELECT 1 FROM outreach_agent_tasks t WHERE t.contact_id = j.contact_id AND t.status IN ('pending', 'running'))
        AND NOT EXISTS (SELECT 1 FROM outreach_calls oc WHERE oc.contact_id = j.contact_id AND oc.ended_at IS NULL)
      LIMIT 50`,
    [new Date(now.getTime() - 24 * 3600_000)]
  )
  for (const r of stale.rows as { id: string }[]) {
    await failJob(r.id, 'no_outcome', 'stale', now)
    sum.failed++
  }
}

/** Puts a claimed job back in the queue for later; its run (if one was made) ends so the phone is free. */
async function deferJob(job: JobRow, until: Date, now: Date, sum: JobsRun): Promise<void> {
  await outreachPool().query(`UPDATE outreach_agent_runs SET status = 'stopped', updated_at = $2, ended_at = $2 WHERE job_id = $1 AND status = 'active'`, [job.id, now])
  await setJobStatus(job.id, 'queued', { dueAt: until, now })
  sum.deferred++
}

/** The job's first touch: gates, then its run, then a call or a WhatsApp turn. */
async function startJob(job: JobRow, now: Date, sum: JobsRun): Promise<void> {
  const contact = await freshContact(job.contact_id)
  const skill = await loadJobSkill(job)
  if (!contact || !skill) {
    await failJob(job.id, 'error', contact ? 'agent_missing' : 'no_contact', now)
    sum.failed++
    return
  }
  const meta = skill.skill.meta
  const cancel = async (reason: string) => {
    await cancelJob(job.id, AGENT_ACTOR, reason, now)
    sum.cancelled++
  }
  if (await stopped(contact)) return cancel('opted_out')
  const test = isTestJob(job)
  const state = await getProgramState(settingsProgram(contact)).catch(() => null)
  if (!test && (!state || !mayReach(state, contact.phone))) return deferJob(job, new Date(now.getTime() + 3600_000), now, sum)
  if (!test && state && !inCallingWindow(now, state) && !isTestNumber(state, contact.phone)) return deferJob(job, nextWindowTime(now, state), now, sum)
  const voiceFirst = meta.flow !== 'whatsapp_only' && meta.channels.includes('voice')
  if (meta.purpose === 'promotional') {
    if (!test && (await onDndList(contact))) return cancel('dnd')
    // A promotional call needs a checked-clear DND status, like the Showcase dialler; test numbers are exempt.
    if (!test && voiceFirst && contact.dnd_status !== 'clear' && !(state?.test_numbers ?? []).includes(contact.phone)) return cancel('dnd_unchecked')
    if (meta.audience === 'shopper' && (await shopperConsent(contact.phone)).marketingOptOut) return cancel('marketing_opt_out')
  }

  const run = await runs.createRun({ contactId: contact.id, skillVersionId: skill.versionId, skillRef: skill.ref, jobId: job.id })
  if (run.job_id !== job.id) return deferJob(job, new Date(now.getTime() + JOB_DEFER_MS), now, sum)
  if (isTaskContact(contact) && contact.status !== 'interested') {
    await outreachPool().query(`UPDATE outreach_contacts SET status = 'interested', updated_at = now() WHERE id = $1 AND status NOT IN ('opted_out', 'suppressed')`, [contact.id])
    await recordEvent(contact.id, 'status_change', { actor: AGENT_ACTOR, data: { from: contact.status, to: 'interested', jobId: job.id } })
  }

  if (voiceFirst) {
    const r = await dialFor(contact, { kind: 'job', job }, now)
    if ('callId' in r) {
      await setJobStatus(job.id, 'active', { attempts: job.attempts + 1, now })
      sum.started++
    } else if ('reschedule' in r) await deferJob(job, r.reschedule, now, sum)
    else if (CANCEL_REASONS.has(r.fail)) await cancel(r.fail)
    else {
      await failJob(job.id, r.fail === 'call_limit' ? 'unreachable' : 'error', r.fail, now)
      sum.failed++
    }
    return
  }
  // WhatsApp first: only with the person's opt-in (the shopper's order-update choice, or consent recorded earlier).
  const consent = !!contact.consent_whatsapp_at || (meta.audience === 'shopper' && (await shopperConsent(contact.phone)).whatsappOptIn)
  if (!consent) return cancel('no_whatsapp_consent')
  if (!skill.skill.sections.follow_up) {
    await failJob(job.id, 'error', 'no_follow_up_section', now)
    sum.failed++
    return
  }
  await runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'whatsapp_turn', dueAt: now, reason: 'kickoff', createdBy: AGENT_ACTOR })
  await setJobStatus(job.id, 'active', { attempts: job.attempts + 1, now })
  sum.started++
}

/**
 * The cron's job half (after the dialler, before the agent's own tasks): queued jobs that are due, a few at a time.
 * One live job per phone; outside the calling window or while the phone is busy a job stays queued.
 */
export async function runDueJobs(now: Date = new Date(), limit = 10): Promise<JobsRun> {
  const sum: JobsRun = { claimed: 0, started: 0, deferred: 0, cancelled: 0, failed: 0 }
  await sweepJobs(now, sum)
  const due = await outreachPool().query(
    `SELECT j.id FROM outreach_jobs j JOIN outreach_skills s ON s.id = j.skill_id
      WHERE j.status = 'queued' AND j.due_at <= $1 AND s.archived_at IS NULL AND (s.status = 'active' OR j.source = 'test')
      ORDER BY j.due_at LIMIT $2`,
    [now, limit]
  )
  for (const { id } of due.rows as { id: string }[]) {
    let job: JobRow | 'busy' | null = null
    try {
      job = await claimJob(id, now)
      if (job === 'busy') {
        await setJobStatus(id, 'queued', { dueAt: new Date(now.getTime() + JOB_DEFER_MS), now })
        sum.deferred++
      } else if (job) {
        sum.claimed++
        await startJob(job, now, sum)
      }
    } catch (e) {
      log(`job ${id} failed to start`, e)
      if (job && job !== 'busy') {
        await outreachPool().query(`UPDATE outreach_agent_runs SET status = 'stopped', updated_at = $2, ended_at = $2 WHERE job_id = $1 AND status = 'active'`, [id, now]).catch(() => {})
        await setJobStatus(id, 'queued', { dueAt: new Date(now.getTime() + RETRY_MS), now }).catch(() => {})
      }
      sum.deferred++
    }
  }
  return sum
}

// ---- first touch ----

/** What the dialler does with a due contact: ring it, start on WhatsApp (whatsapp_only skills, with consent), or skip it. */
export async function planFirstTouch(contact: OutreachContact, now: Date = new Date()): Promise<'call' | 'whatsapp' | 'skip'> {
  const { run, skill } = await ensureRun(contact, now)
  const { flow, channels } = skill.skill.meta
  if (flow !== 'whatsapp_only' && channels.includes('voice')) return 'call'
  try {
    if (!contact.consent_whatsapp_at) {
      await transition(contact, 'failed', { actor: AGENT_ACTOR, data: { reason: 'no_whatsapp_consent' } })
      return 'skip'
    }
    await transition(contact, 'interested', { actor: AGENT_ACTOR, data: { reason: 'whatsapp_first_touch' } })
  } catch (e) {
    if (e instanceof InvalidTransitionError) return 'skip'
    throw e
  }
  await runs.scheduleTask({ runId: run.id, contactId: contact.id, kind: 'whatsapp_turn', dueAt: now, reason: 'kickoff', createdBy: AGENT_ACTOR })
  return 'whatsapp'
}
