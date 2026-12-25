// The shape of a call transcript turn, shared by the call events, the call panel and the workflow call node.

export interface TranscriptTurn {
  role: 'agent' | 'caller'
  text: string
  at?: string
  /** The caller spoke over this agent line. */
  interrupted?: boolean
  /** A filler or the failure apology: spoken for want of a reply, so it is none. */
  fixed?: boolean
}

const CALLER_ROLES = new Set(['user', 'caller', 'customer', 'human'])
const AGENT_ROLES = new Set(['agent', 'assistant', 'bot', 'ai'])

/** voice-service turns ({role: user|agent, text, at}) as {role: agent|caller, text, at}; anything else dropped. */
export function normalizeTurns(raw: unknown, max = 500): TranscriptTurn[] {
  if (!Array.isArray(raw)) return []
  const out: TranscriptTurn[] = []
  for (const t of raw) {
    if (!t || typeof t !== 'object') continue
    const o = t as Record<string, unknown>
    const role = String(o.role ?? o.speaker ?? '').toLowerCase()
    const text = typeof o.text === 'string' ? o.text : typeof o.content === 'string' ? o.content : ''
    const r = CALLER_ROLES.has(role) ? 'caller' : AGENT_ROLES.has(role) ? 'agent' : null
    if (!r || !text.trim()) continue
    out.push({ role: r, text: text.trim().slice(0, 2000), ...(typeof o.at === 'string' ? { at: o.at.slice(0, 40) } : {}), ...(o.interrupted === true ? { interrupted: true } : {}), ...(o.fixed === true ? { fixed: true } : {}) })
    if (out.length >= max) break
  }
  return out
}
