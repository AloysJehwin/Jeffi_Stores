import { mergeVoiceSettings, VOICE_PROVIDERS, type VoiceProviderName, type VoiceSettings } from '@/lib/providers/voice-settings'
import { outreachPool } from './db'
import type { AgentLlm, CallSpeech, LlmToolSchema, VoiceEngine } from './agent/types'
import type { OutreachCall, OutreachContact, OutreachLanguage } from './types'

// The leaf helpers behind GET /api/internal/outreach/calls/{callId}/session; the session itself is built by
// agent/runtime.ts buildVoiceSession (this file must not import the runtime).

export const MAX_DURATION_S = 720
export const SILENCE_S = 14

export interface CallContext {
  call: OutreachCall
  contact: OutreachContact
}

export async function loadCallContext(callId: string): Promise<CallContext | null> {
  const pool = outreachPool()
  const c = await pool.query(`SELECT * FROM outreach_calls WHERE id = $1`, [callId])
  const call = c.rows[0] as OutreachCall | undefined
  if (!call) return null
  const k = await pool.query(`SELECT * FROM outreach_contacts WHERE id = $1`, [call.contact_id])
  const contact = k.rows[0] as OutreachContact | undefined
  return contact ? { call, contact } : null
}

/** Keeps the agent skill version that ran the call, for the KPI views. Never throws: the call goes on without it. */
export async function recordAgentRef(callId: string, ref: string | null | undefined): Promise<void> {
  if (!ref) return
  try {
    await outreachPool().query(`UPDATE outreach_calls SET agent_ref = $2 WHERE id = $1 AND agent_ref IS DISTINCT FROM $2`, [callId, ref.slice(0, 200)])
  } catch (e) {
    console.warn(`[outreach] agent version not kept on call ${callId}:`, (e as Error)?.message)
  }
}

/** The non-secret voice settings (Settings → Providers): which provider, caller IDs, test numbers, voices. */
export async function readVoiceSettings(): Promise<{ provider: VoiceProviderName; settings: VoiceSettings }> {
  const r = await outreachPool().query(
    `SELECT key, value FROM platform_provider_settings WHERE tenant_id IS NULL AND key IN ('voice_provider', 'voice_config')`
  )
  const m = new Map(r.rows.map((x: { key: string; value: unknown }) => [x.key, x.value]))
  const p = m.get('voice_provider')
  return {
    provider: VOICE_PROVIDERS.includes(p as VoiceProviderName) ? (p as VoiceProviderName) : 'exotel',
    settings: mergeVoiceSettings(m.get('voice_config')),
  }
}

/** Whether a preview link reached them: a preview_ready WhatsApp (sent or captured) that did not fail. With `callId`, since that call was placed. */
export async function previewLinkSent(contactId: string, callId: string | null = null): Promise<boolean> {
  const r = await outreachPool().query(
    `SELECT 1 FROM outreach_events
      WHERE contact_id = $1 AND kind = 'whatsapp_out' AND data->>'template' = 'preview_ready' AND COALESCE(data->>'status', '') <> 'failed'
        AND ($2::uuid IS NULL OR created_at >= (SELECT created_at FROM outreach_calls WHERE id = $2::uuid))
      LIMIT 1`,
    [contactId, callId]
  )
  return r.rows.length > 0
}

/** An earlier answered call with this contact (other than `exceptCallId`). */
export async function hadAnsweredCall(contactId: string, exceptCallId: string | null = null): Promise<boolean> {
  const r = await outreachPool().query(
    `SELECT 1 FROM outreach_calls WHERE contact_id = $1 AND id IS DISTINCT FROM $2 AND answered_at IS NOT NULL LIMIT 1`,
    [contactId, exceptCallId]
  )
  return r.rows.length > 0
}

export interface CallSession {
  language: OutreachLanguage
  persona: { name: string; voiceId: string }
  systemPrompt: string
  greeting: string
  tools: LlmToolSchema[]
  maxDurationS: number
  silenceS: number
  apology: string
  /** They agreed to WhatsApp messages: only then may a goodbye mention one. */
  consentWhatsApp: boolean
  testNumbers: string[]
  scriptVersion: string
  /** The skill ref the run is pinned to ("<slug>@v<n>", or the builtin's script version). */
  skillRef: string
  /** Tool calls the model may chain before it answers; set only for a call with an attached agent. */
  maxToolCallsPerTurn?: number
  /** A workflow call's speech engines (voice.stt / voice.tts); voice-service lays them over Settings › Providers. */
  speech?: CallSpeech
  /** A workflow call's model settings (its AI Agent); voice-service takes only models it allows. */
  llm?: AgentLlm
  /** A workflow call's voice engine (the Phone Call node); absent: the speech pipeline. */
  voiceEngine?: VoiceEngine
}
