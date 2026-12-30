import type { CallSession } from '../../session'
import { LANGUAGES } from '../../types'
import { AGENT_MODELS, SPEECH_ENGINES, SYNC_ONLY_TOOLS } from '../node-manifest/attach'
import type { PlaceCallInput } from '../../voice-client'

// What voice-service requires of the two things the controller hands it (infra/docs/workflows/CALL_AGENT_ARCHITECTURE.md §4):
// the dial request and the session. The fake voice-service checks every call against these, so a setting voice-service
// would ignore or refuse shows up as a problem line in tests instead of on a live call.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/
const STT_MODES = new Set(['transcribe', 'translate', 'verbatim', 'translit', 'codemix'])

/** Problems with the body of POST /calls; empty when voice-service would take it. */
export function dialProblems(i: Partial<PlaceCallInput>): string[] {
  const out: string[] = []
  if (!i.callId || !UUID.test(i.callId)) out.push('callId is not a uuid')
  if (!i.to || !/^\+\d{8,15}$/.test(i.to)) out.push('to is not an E.164 number')
  if (!i.from || !String(i.from).trim()) out.push('from is empty (no caller id configured)')
  if (!i.language || !(LANGUAGES as readonly string[]).includes(i.language)) out.push('language is not one voice-service speaks')
  return out
}

/** Problems with the session voice-service fetches when the call connects; empty when it can run the call as written. */
export function sessionProblems(s: CallSession): string[] {
  const out: string[] = []
  if (!s.systemPrompt?.trim()) out.push('systemPrompt is empty')
  if (!s.greeting?.trim()) out.push('greeting is empty')
  if (!(LANGUAGES as readonly string[]).includes(s.language)) out.push(`language ${s.language} is not spoken`)
  if (typeof s.persona?.voiceId !== 'string') out.push('persona.voiceId is not a string')
  const names = new Set<string>()
  for (const t of s.tools ?? []) {
    if (!TOOL_NAME.test(t.name)) out.push(`tool name ${t.name} is not usable by the model`)
    if (names.has(t.name)) out.push(`tool ${t.name} is offered twice`)
    names.add(t.name)
    if (!t.description?.trim()) out.push(`tool ${t.name} has no description`)
    if ((t.input_schema as { type?: unknown })?.type !== 'object') out.push(`tool ${t.name} input_schema is not an object schema`)
    if (t.background && SYNC_ONLY_TOOLS.has(t.name)) out.push(`tool ${t.name} must finish inside the turn but is marked background`)
    if (t.timeoutS !== undefined && !(t.timeoutS > 0 && t.timeoutS <= 120)) out.push(`tool ${t.name} timeoutS ${t.timeoutS} is out of range`)
  }
  if (s.maxToolCallsPerTurn !== undefined && !(s.maxToolCallsPerTurn >= 1 && s.maxToolCallsPerTurn <= 10)) out.push('maxToolCallsPerTurn is out of range')
  if (s.llm?.model && !(AGENT_MODELS as readonly string[]).includes(s.llm.model)) out.push(`llm.model ${s.llm.model} is not on voice-service's allowlist`)
  if (s.llm?.maxTokens !== undefined && !(s.llm.maxTokens >= 100 && s.llm.maxTokens <= 1000)) out.push('llm.maxTokens is out of range')
  for (const [side, e] of Object.entries(s.speech ?? {}) as unknown as [string, Record<string, unknown> | undefined][]) {
    if (!e) continue
    if (e.provider !== undefined && !(SPEECH_ENGINES as readonly unknown[]).includes(e.provider)) out.push(`speech.${side}.provider ${String(e.provider)} is unknown`)
    if (side === 'stt' && e.mode !== undefined && !STT_MODES.has(String(e.mode))) out.push(`speech.stt.mode ${String(e.mode)} is unknown`)
    if (side === 'tts' && typeof e.speed === 'number' && !(e.speed >= 0.5 && e.speed <= 2)) out.push('speech.tts.speed is out of range')
  }
  if (s.speech?.tts?.voice && s.persona?.voiceId !== s.speech.tts.voice) out.push('the TTS node voice did not reach persona.voiceId')
  return out
}
