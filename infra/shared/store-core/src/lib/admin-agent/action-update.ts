// What the panel tells the assistant after the admin approves or rejects its action cards, so it carries on
// without being asked. Stored as the user message (marker + JSON): drawn as a compact bubble in the admin's
// language, and turned into plain text for the model (actionUpdateForModel).

export const ACTION_UPDATE = '__action_update__'
/** The chat route's cap for an update (a batch of up to 25 actions); typed messages keep theirs. */
export const ACTION_UPDATE_MAX_CHARS = 12000

export interface ActionUpdateItem {
  id: string
  kind: string
  /** The card's confirmation line. */
  summary: string
  decision: 'approve' | 'reject'
  ok: boolean
  /** Short result when it ran, else the error. */
  result?: string
}

const SUMMARY_CHARS = 160
const RESULT_CHARS = 300
const BUDGET = 10500
const ITEM_OVERHEAD = 110

export function clipText(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** A short, readable result: an API call's status and body, a message, else the value as JSON. */
export function summarizeActionResult(v: unknown, max = RESULT_CHARS): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return clipText(v, max)
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>
    if (typeof o.status === 'number' && 'body' in o) {
      return clipText(`HTTP ${o.status} ${typeof o.body === 'string' ? o.body : JSON.stringify(o.body ?? null)}`, max)
    }
    for (const k of ['message', 'summary']) if (typeof o[k] === 'string' && o[k]) return clipText(o[k] as string, max)
  }
  let s: string
  try {
    s = JSON.stringify(v)
  } catch {
    s = String(v)
  }
  return clipText(s, max)
}

export function encodeActionUpdate(items: ActionUpdateItem[]): string {
  const encode = (resultChars: number, summaryChars: number) =>
    ACTION_UPDATE +
    JSON.stringify({
      items: items.map(i => ({
        id: i.id,
        kind: i.kind,
        summary: clipText(i.summary, summaryChars),
        decision: i.decision,
        ok: i.ok,
        ...(i.result && resultChars ? { result: clipText(i.result, resultChars) } : {}),
      })),
    })
  // Results shrink first (escaping can grow them), then summaries, to stay under the chat route's cap.
  let resultChars = Math.max(60, Math.min(RESULT_CHARS, Math.floor(BUDGET / Math.max(1, items.length)) - ITEM_OVERHEAD - SUMMARY_CHARS))
  for (let summaryChars = SUMMARY_CHARS; ; summaryChars = Math.floor(summaryChars / 2)) {
    for (; resultChars >= 30; resultChars = Math.floor(resultChars / 2)) {
      const text = encode(resultChars, summaryChars)
      if (text.length <= ACTION_UPDATE_MAX_CHARS) return text
    }
    const text = encode(0, summaryChars)
    if (text.length <= ACTION_UPDATE_MAX_CHARS || summaryChars <= 20) return text
    resultChars = 0
  }
}

export const isActionUpdate = (text: string | null | undefined) => !!text?.startsWith(ACTION_UPDATE)

/** The items of an update; null for any other message, [] for a malformed one. */
export function parseActionUpdate(text: string | null | undefined): ActionUpdateItem[] | null {
  if (!text || !isActionUpdate(text)) return null
  try {
    const v = JSON.parse(text.slice(ACTION_UPDATE.length))
    const items: unknown[] = Array.isArray(v?.items) ? v.items : []
    return items
      .filter((i): i is Record<string, unknown> => !!i && typeof i === 'object')
      .map((i): ActionUpdateItem => ({
        id: String(i.id ?? ''),
        kind: String(i.kind ?? ''),
        summary: String(i.summary ?? ''),
        decision: i.decision === 'reject' ? 'reject' : 'approve',
        ok: i.ok === true,
        ...(typeof i.result === 'string' && i.result ? { result: i.result } : {}),
      }))
  } catch {
    return []
  }
}

/** The update as the model reads it; null for any other message. */
export function actionUpdateForModel(text: string | null | undefined): string | null {
  const items = parseActionUpdate(text)
  if (!items) return null
  const lines = items.map(i => {
    const what = `${i.summary || i.kind} [${i.kind}, action ${i.id}]`
    if (i.decision === 'reject') return i.ok ? `- I rejected: ${what}.` : `- I tried to reject ${what}, but it failed: ${i.result || 'unknown error'}.`
    return i.ok ? `- I approved: ${what}. Result: ${i.result || 'done'}` : `- I approved: ${what}. It failed: ${i.result || 'unknown error'}`
  })
  return `[Action update] Sent by the panel when I decided on your action cards:\n${lines.join('\n') || '- (no details)'}`
}
