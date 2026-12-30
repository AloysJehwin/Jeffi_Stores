import type { CallSession } from '../../session'
import type { TranscriptTurn } from '../../turns'
import type { PlaceCallInput } from '../../voice-client'

// The fake voice-service's script and record (infra/docs/workflows/CALL_AGENT_ARCHITECTURE.md §9).

export interface SimToolCall {
  tool: string
  args?: Record<string, unknown>
}

/** One exchange: the caller speaks, then the scripted model calls its tools in order and says its line. */
export interface SimTurn {
  caller?: string
  /** Said over the agent's goodbye: the end is off and the call goes on, as with voice-service. */
  overGoodbye?: boolean
  tools?: SimToolCall[]
  /** What the model says after its tools; a tool's own spoken line (`say`) replaces it, as on a live call. */
  say?: string
}

export type SimRing = 'answered' | 'no_answer' | 'busy' | 'voicemail' | 'error'

export interface CallScript {
  /** How the line behaves; default answered. */
  ring?: SimRing
  turns?: SimTurn[]
  /** Recorded at the end through setOutcome (else markOutcome) when the agent has not closed the call itself. */
  outcome?: string
  /** Who hangs up when the script ends and no tool did; default the caller. */
  hangupBy?: 'caller' | 'agent'
  /** Wait for background tools to report before hanging up (a long call); false: hang up at once (a short one). Default true. */
  settleBackground?: boolean
}

export interface SimCallInfo {
  callId: string
  /** 1 for the first call this fake took. */
  n: number
  input: PlaceCallInput
}

export type ScriptSource = CallScript | ((call: SimCallInfo) => CallScript)

export interface SimToolRun {
  tool: string
  /** Sent to the controller as background (the session marked it so). */
  background: boolean
  /** The session offered it to the model; false is a model calling a tool it was never given. */
  offered: boolean
  ok: boolean
  status: number
  durationMs: number
  say?: string
  end?: boolean
  error?: string
  data?: Record<string, unknown>
}

export interface SimCall {
  callId: string
  n: number
  input: PlaceCallInput
  script: CallScript
  providerCallId: string
  session: CallSession | null
  /** Problems with the dial request and the session (contract.ts), and with how the script used the tools. */
  problems: string[]
  transcript: TranscriptTurn[]
  tools: SimToolRun[]
  /** Background results the controller posted to /inject: told to the caller, or refused because the call had ended. */
  injected: { tool: string; text: string; told: boolean }[]
  events: string[]
  /** Wait tools slower than the filler delay (a filler line played). */
  fillers: number
  /** Turns whose wait tools together ran past the turn budget. */
  overBudget: { turn: number; waitMs: number }[]
  ended: boolean
  hangupBy: string | null
  /** The terminal event posted. */
  endedWith: string | null
  redialLanguage: string | null
}
