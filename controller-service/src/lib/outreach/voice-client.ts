import type { NextRequest } from 'next/server'
import { resilientFetch } from '@jeffi/resilience'
import { signServiceToken, verifyServiceToken, type ServiceClaims } from '@jeffi/service-auth'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'

// The controller ⇄ voice-service link (plan §8), both ways on the repo's service token (SERVICE_AUTH_SECRET).
// Controller → voice: POST /calls, POST /calls/{id}/hangup at VOICE_SERVICE_URL.
// Voice → controller: the internal outreach call routes accept a token whose `service` is "voice".

/** Local runs only: answers dials with the scripted fake voice-service (workflows/simulate) instead of the real one. */
export const callSimulatorOn = (): boolean => process.env.OUTREACH_CALL_SIMULATOR === '1' && process.env.NODE_ENV !== 'production'
const simulator = async () => (await import('./workflows/simulate')).localSimulator()

export const voiceServiceUrl = (): string | null => {
  if (callSimulatorOn()) return 'http://call-simulator.invalid'
  const u = process.env.VOICE_SERVICE_URL?.trim()
  return u ? u.replace(/\/+$/, '') : null
}

export class VoiceServiceError extends Error {
  constructor(
    message: string,
    /** HTTP status from voice-service; 0 when it never answered (the call may still have been placed) */
    public status: number,
    public detail: Record<string, unknown> = {}
  ) {
    super(message)
    this.name = 'VoiceServiceError'
  }
  /** voice-service answered and refused: nothing was dialled. */
  get refused() {
    return this.status >= 400
  }
}

const token = () => signServiceToken({ service: 'controller', tenantId: PLATFORM_TENANT_ID, internal: true })

async function post(path: string, body: unknown, timeoutMs: number): Promise<{ status: number; json: Record<string, unknown> }> {
  const base = voiceServiceUrl()
  if (!base) throw new VoiceServiceError('VOICE_SERVICE_URL is not set', 503, { missing: ['VOICE_SERVICE_URL'] })
  let res: Response
  try {
    res = await resilientFetch('voice', `${base}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    }, { timeoutMs: 0 })
  } catch (e) {
    // Nothing listening there (or the breaker refused): the request never reached voice-service, so nothing rang (a timeout still might have).
    const code = (e as { cause?: { code?: string } })?.cause?.code ?? ''
    if (['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ECIRCUITOPEN', 'EBULKHEAD'].includes(code)) throw new VoiceServiceError('voice-service is not running', 503, { code })
    throw new VoiceServiceError(`voice-service unreachable: ${(e as Error)?.name || 'error'}`, 0)
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { status: res.status, json: json && typeof json === 'object' ? json : {} }
}

export interface PlaceCallInput {
  callId: string
  to: string
  from: string
  language: string
}

/** Asks voice-service to dial. Idempotent per callId on its side. */
export async function placeCall(input: PlaceCallInput): Promise<{ providerCallId: string; duplicate: boolean }> {
  if (callSimulatorOn()) return (await simulator()).placeCall(input)
  const { status, json } = await post('/calls', input, 25_000)
  if (status !== 200 || typeof json.providerCallId !== 'string') {
    const { error, ...detail } = json
    throw new VoiceServiceError(typeof error === 'string' ? error : `voice-service answered ${status}`, status || 502, detail)
  }
  return { providerCallId: json.providerCallId, duplicate: json.duplicate === true }
}

export async function hangupCall(callId: string): Promise<boolean> {
  if (callSimulatorOn()) return (await simulator()).hangupCall(callId)
  const { status, json } = await post(`/calls/${encodeURIComponent(callId)}/hangup`, {}, 10_000)
  return status === 200 && json.ok === true
}

/** A background tool's result for the live call; false when the call is no longer live (voice-service answers 404). */
export async function injectToolResult(callId: string, r: { tool: string; toolCallId?: string; text: string }): Promise<boolean> {
  if (callSimulatorOn()) return (await simulator()).injectToolResult(callId, r)
  const { status, json } = await post(`/calls/${encodeURIComponent(callId)}/inject`, { tool: r.tool, toolCallId: r.toolCallId ?? null, text: r.text }, 10_000)
  return status === 200 && json.ok === true
}

/** A change to their site for the live call (call-news.ts); false when the call is no longer live. */
export async function injectChange(callId: string, change: Record<string, unknown>): Promise<boolean> {
  if (callSimulatorOn()) return false
  const { status, json } = await post(`/calls/${encodeURIComponent(callId)}/inject`, { change }, 10_000)
  return status === 200 && json.ok === true
}

const VOICE_SERVICES = new Set(['voice', 'voice-service'])

/** The voice-service caller of an internal call route, or null. A token bound to another call is refused. */
export function verifyVoiceRequest(req: NextRequest, callId: string): (ServiceClaims & { callId?: string }) | null {
  const h = req.headers.get('authorization') || ''
  const raw = /^bearer /i.test(h) ? h.slice(7).trim() : undefined
  let claims: (ServiceClaims & { callId?: string }) | null
  try {
    claims = verifyServiceToken(raw)
  } catch {
    return null
  }
  if (!claims || !VOICE_SERVICES.has(claims.service)) return null
  if (claims.callId !== undefined && claims.callId !== callId) return null
  return claims
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
