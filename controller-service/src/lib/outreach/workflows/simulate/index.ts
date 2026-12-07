import { FakeVoiceService, type FakeVoiceOptions } from './fake-voice'

// The call simulator (docs/workflows/CALL_AGENT_ARCHITECTURE.md §9). Tests build a FakeVoiceService and point the voice
// client's placeCall / hangupCall / injectToolResult at it; local runs set OUTREACH_CALL_SIMULATOR=1 and voice-client.ts
// routes to the shared one below. Never active in production.

export { FakeVoiceService, type FakeVoiceOptions } from './fake-voice'
export { dialProblems, sessionProblems } from './contract'
export type { CallScript, ScriptSource, SimCall, SimCallInfo, SimRing, SimToolCall, SimToolRun, SimTurn } from './types'

let shared: FakeVoiceService | null = null

/** The simulator local runs dial into: every call answers, the caller says hello and agrees, and the call ends after a few seconds. */
export function localSimulator(opts: FakeVoiceOptions = {}): FakeVoiceService {
  shared ??= new FakeVoiceService({ autoStartMs: 1500, ...opts })
  return shared
}

/** Polls until `check` is truthy; throws with `what` when it never is. For tests that wait on a run the engine advances in the background. */
export async function until<T>(check: () => Promise<T | null | undefined | false> | T | null | undefined | false, what: string, timeoutMs = 20_000, everyMs = 100): Promise<T> {
  const t0 = Date.now()
  for (;;) {
    const v = await check()
    if (v) return v
    if (Date.now() - t0 > timeoutMs) throw new Error(`timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, everyMs))
  }
}
