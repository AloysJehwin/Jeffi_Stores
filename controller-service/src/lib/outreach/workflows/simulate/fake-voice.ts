import { VoiceServiceError, type PlaceCallInput } from '../../voice-client'
import type { TranscriptTurn } from '../../turns'
import { dialProblems, sessionProblems } from './contract'
import type { CallScript, ScriptSource, SimCall, SimToolRun, SimTurn } from './types'

// A fake voice-service for tests and local runs (infra/docs/workflows/CALL_AGENT_ARCHITECTURE.md §9). It takes the dial request the
// call node builds, then plays the call the way voice-service would: it fetches the real session, speaks the greeting, walks a
// script of caller lines, runs the scripted model's tool calls through the real tools route (waiting ones awaited, background
// ones acknowledged at once and reported later through inject), posts the call events and ends the call. Nothing is a stub on
// the controller side: session builder, tools route and events handler are the ones a live call reaches.

export interface FakeVoiceOptions {
  /** One per call this fake takes, in order; the last repeats. */
  scripts?: ScriptSource[]
  /** Start each call this many ms after the dial; null: the test plays it (play / playPending). */
  autoStartMs?: number | null
  /** voice-service plays a filler when a wait tool takes longer than this. */
  fillerAfterMs?: number
  /** The most wait tools may hold one turn before the caller notices the silence. */
  turnBudgetMs?: number
  /** Refuse every dial like an unconfigured provider (503 with the settings it lacks). */
  refuse?: { status: number; missing?: string[] }
  /** How long a call waits for its background tools to report before it hangs up. */
  settleMs?: number
}

const DEFAULT_SCRIPT: CallScript = { turns: [{ caller: 'Hello?' }, { caller: 'Yes, tell me more.', say: 'Thank you for your time.' }] }
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const asVoiceTurns = (t: TranscriptTurn[]) => t.map(x => ({ role: x.role === 'caller' ? 'user' : 'agent', text: x.text, at: x.at }))
// What voice-service sends with each tool call (heard_lately): the caller's last four turns, the newest 1,200 characters.
const heardLately = (t: TranscriptTurn[]) => t.filter(x => x.role === 'caller').map(x => x.text).slice(-4).join(' | ').slice(-1200)

export class FakeVoiceService {
  readonly calls = new Map<string, SimCall>()
  private order: string[] = []
  private played = new Map<string, Promise<SimCall>>()
  private started = new Map<string, number>()
  private reported = new Map<string, number>()
  private toTell = new Map<string, string[]>()
  private hungUp = new Set<string>()
  private seq = 0

  constructor(private opts: FakeVoiceOptions = {}) {}

  /** Calls in the order they were dialled. */
  all = (): SimCall[] => this.order.map(id => this.calls.get(id)!)

  private scriptFor(n: number, input: PlaceCallInput, callId: string): CallScript {
    const list = this.opts.scripts ?? []
    const s = list.length ? list[Math.min(n - 1, list.length - 1)] : DEFAULT_SCRIPT
    return typeof s === 'function' ? s({ callId, n, input }) : s
  }

  /** POST /calls: validates the body, takes the call once per callId. */
  placeCall = async (input: PlaceCallInput): Promise<{ providerCallId: string; duplicate: boolean }> => {
    if (this.opts.refuse) throw new VoiceServiceError('voice-service is not set up', this.opts.refuse.status, { ...(this.opts.refuse.missing ? { missing: this.opts.refuse.missing } : {}) })
    const bad = dialProblems(input)
    const known = this.calls.get(input.callId)
    if (known) return { providerCallId: known.providerCallId, duplicate: true }
    if (bad.length) throw new VoiceServiceError(`invalid request: ${bad.join('; ')}`, 422, { problems: bad })
    const n = this.order.length + 1
    const call: SimCall = {
      callId: input.callId,
      n,
      input,
      script: this.scriptFor(n, input, input.callId),
      providerCallId: `sim-${input.callId.slice(0, 8)}`,
      session: null,
      problems: [],
      transcript: [],
      tools: [],
      injected: [],
      events: [],
      fillers: 0,
      overBudget: [],
      ended: false,
      hangupBy: null,
      endedWith: null,
      redialLanguage: null,
    }
    this.calls.set(call.callId, call)
    this.order.push(call.callId)
    if (this.opts.autoStartMs != null) setTimeout(() => void this.play(call.callId).catch(e => console.error('[simulator] call failed:', (e as Error)?.message)), this.opts.autoStartMs)
    return { providerCallId: call.providerCallId, duplicate: false }
  }

  /** POST /calls/{id}/hangup: true while the call is live. */
  hangupCall = async (callId: string): Promise<boolean> => {
    const c = this.calls.get(callId)
    if (!c || c.ended) return false
    this.hungUp.add(callId)
    return true
  }

  /** POST /calls/{id}/inject: a background tool's result; refused (the controller keeps it on the run) once the call has ended. */
  injectToolResult = async (callId: string, r: { tool: string; toolCallId?: string; text: string }): Promise<boolean> => {
    const c = this.calls.get(callId)
    const live = !!c && !c.ended && this.played.has(callId)
    if (c) c.injected.push({ tool: r.tool, text: r.text, told: live })
    this.reported.set(callId, (this.reported.get(callId) ?? 0) + 1)
    if (!live) return false
    this.toTell.set(callId, [...(this.toTell.get(callId) ?? []), r.text])
    return true
  }

  play(callId: string): Promise<SimCall> {
    const call = this.calls.get(callId)
    if (!call) return Promise.reject(new Error(`the simulator took no call ${callId}`))
    let p = this.played.get(callId)
    if (!p) {
      p = this.run(call)
      this.played.set(callId, p)
    }
    return p
  }

  /** Plays every dialled call that has not been played, one after another, and returns them. */
  async playPending(): Promise<SimCall[]> {
    const out: SimCall[] = []
    for (const id of this.order) if (!this.played.has(id)) out.push(await this.play(id))
    return out
  }

  /** Plays calls as they appear (a run may dial the next one after a call ends) until none has been dialled for `quietMs`. */
  async settle(quietMs = 600, timeoutMs = 30_000): Promise<SimCall[]> {
    const t0 = Date.now()
    let lastNew = Date.now()
    for (;;) {
      const fresh = await this.playPending()
      if (fresh.length) lastNew = Date.now()
      if (Date.now() - lastNew >= quietMs || Date.now() - t0 > timeoutMs) return this.all()
      await sleep(50)
    }
  }

  private async run(call: SimCall): Promise<SimCall> {
    const { handleCallEvent } = await import('../../call-events')
    const { buildVoiceSession } = await import('../../agent/runtime')
    const { runTool } = await import('../../tools')
    const id = call.callId
    const t0 = Date.now()
    let clock = t0
    const at = () => new Date(clock).toISOString()
    let sent = 0
    const post = async (type: string, data: Record<string, unknown> = {}) => {
      call.events.push(type)
      const r = await handleCallEvent(id, { type, at: at(), data })
      if (r.status >= 400) call.problems.push(`event ${type} refused: ${r.status} ${JSON.stringify(r.body)}`)
      return r
    }
    const flush = async () => {
      if (sent >= call.transcript.length) return
      const turns = asVoiceTurns(call.transcript.slice(sent))
      sent = call.transcript.length
      await post('transcript', { turns })
    }
    const finish = async (type: string, data: Record<string, unknown> = {}) => {
      call.ended = true
      call.endedWith = type
      await post(type, data)
      return call
    }
    const say = (role: TranscriptTurn['role'], text: string) => {
      clock += 1200 + text.length * 35
      call.transcript.push({ role, text, at: at() })
    }

    await post('ringing', { provider: 'simulator', providerCallId: call.providerCallId })
    const ring = call.script.ring ?? 'answered'
    if (ring !== 'answered') {
      clock += 20_000
      return finish(ring === 'error' ? 'error' : ring, ring === 'error' ? { reason: 'simulated provider error' } : { providerStatus: ring })
    }
    clock += 6_000
    await post('answered')
    let session = null as SimCall['session']
    try {
      session = await buildVoiceSession(id)
    } catch (e) {
      call.problems.push(`session threw: ${(e as Error)?.message}`)
    }
    if (!session) return finish('error', { reason: 'no_session' })
    call.session = session
    call.problems.push(...sessionProblems(session).map(p => `session: ${p}`))
    say('agent', session.greeting)

    let closedByTool = false
    let redial: string | null = null
    const tools = session.tools
    const maxPerTurn = session.maxToolCallsPerTurn ?? 3

    const modelTurn = async (turn: SimTurn, index: number) => {
      let spoke = false
      let waitMs = 0
      for (const [i, tc] of (turn.tools ?? []).entries()) {
        if (i >= maxPerTurn) {
          call.problems.push(`turn ${index}: ${tc.tool} is past the ${maxPerTurn} tool calls a turn may chain`)
          break
        }
        const schema = tools.find(t => t.name === tc.tool)
        const run: SimToolRun = { tool: tc.tool, background: schema?.background === true, offered: !!schema, ok: false, status: 0, durationMs: 0 }
        call.tools.push(run)
        if (!schema) {
          call.problems.push(`turn ${index}: the model called ${tc.tool}, which the session did not offer`)
          continue
        }
        const toolCallId = `sim_${call.n}_${++this.seq}`
        const t1 = Date.now()
        const r = await runTool(id, tc.tool, tc.args ?? {}, new Date(), { background: run.background, toolCallId, heard: heardLately(call.transcript) })
        run.durationMs = Date.now() - t1
        run.status = r.status
        run.ok = r.body.ok
        run.say = r.body.say
        run.end = r.body.end
        run.error = r.body.error
        run.data = r.body.data
        if (run.background) {
          const data = (r.body.data ?? {}) as Record<string, unknown>
          if (r.body.ok && data.started === true) {
            if (!data.alreadyStarted) this.started.set(id, (this.started.get(id) ?? 0) + 1)
          } else call.problems.push(`turn ${index}: background tool ${tc.tool} was not started (${r.status} ${r.body.error ?? ''})`)
        } else {
          waitMs += run.durationMs
          if (run.durationMs > (this.opts.fillerAfterMs ?? 1800)) call.fillers++
        }
        // A spoken line is final: voice-service says it verbatim and does not run the model again.
        if (r.body.say) {
          say('agent', r.body.say)
          spoke = true
        }
        if (r.body.redialLanguage) redial = r.body.redialLanguage
        if (r.body.end) closedByTool = true
        if (r.status === 409 || closedByTool) break
      }
      if (waitMs > (this.opts.turnBudgetMs ?? 4000)) call.overBudget.push({ turn: index, waitMs })
      if (!spoke && turn.say) say('agent', turn.say)
    }

    const tellBackground = () => {
      for (const text of this.toTell.get(id) ?? []) say('agent', `Update for you: ${text}`)
      this.toTell.set(id, [])
    }

    for (const [i, turn] of (call.script.turns ?? []).entries()) {
      if (turn.overGoodbye && !redial) closedByTool = false
      if (closedByTool || this.hungUp.has(id)) break
      clock += 900
      if (turn.caller) say('caller', turn.caller)
      // A background result waits for a quiet moment: told before the model's next turn, never over the caller.
      tellBackground()
      await modelTurn(turn, i)
      await flush()
    }

    if (!closedByTool && !this.hungUp.has(id) && call.script.outcome) {
      const code = call.script.outcome
      const tool = tools.some(t => t.name === 'setOutcome') ? { tool: 'setOutcome', args: { outcome: code } } : tools.some(t => t.name === 'markOutcome') ? { tool: 'markOutcome', args: { outcome: code } } : null
      if (tool) await modelTurn({ tools: [tool], say: 'Goodbye.' }, (call.script.turns ?? []).length)
      else call.problems.push(`the script records ${code} but the session offers neither setOutcome nor markOutcome`)
    }

    if (call.script.settleBackground !== false) {
      const until = Date.now() + (this.opts.settleMs ?? 8000)
      while ((this.reported.get(id) ?? 0) < (this.started.get(id) ?? 0) && Date.now() < until) await sleep(25)
      tellBackground()
    }
    await flush()

    const hangupBy = closedByTool ? 'agent' : this.hungUp.has(id) ? 'system' : (call.script.hangupBy ?? 'caller')
    call.hangupBy = hangupBy
    call.redialLanguage = redial
    return finish('ended', {
      durationS: Math.max(1, Math.round((clock - t0) / 1000)),
      transcript: asVoiceTurns(call.transcript),
      hangupBy,
      endReason: hangupBy === 'agent' ? 'agent_hangup' : hangupBy === 'system' ? 'hangup_requested' : 'remote_hangup',
      ...(redial ? { redialLanguage: redial } : {}),
    })
  }
}
