import { outreachPool } from '../../db'
import { ask, asData, clip, DATA_RULE, metered } from './ai-util'
import { errText } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// Conversation memory per subject (table workflow_memory): a rolling summary plus the last N turns. It lives in the
// database, never in process memory, so a restart or another replica keeps it. Used by memory.read / memory.write and by
// the "remember the conversation" option of ai.tool_agent.

export interface Turn {
  role: 'user' | 'assistant'
  text: string
  at: string
}

export interface Memory {
  summary: string
  turns: Turn[]
}

export interface MemorySubject {
  type: string
  id: string
  key: string
}

export const DEFAULT_KEEP = 6
const MAX_KEEP = 40
const MAX_TURN_CHARS = 1500
const MAX_SUMMARY = 1500

export const keepOf = (v: unknown, fallback = DEFAULT_KEEP): number => {
  const n = Number(v)
  return Number.isFinite(n) && v !== '' && v !== null && v !== undefined ? Math.min(MAX_KEEP, Math.max(1, Math.round(n))) : fallback
}

/** Whose memory this is: the run's contact, or for a run with no subject the key the node names. Null when neither. */
export function memorySubject(ctx: NodeContext, keyField = 'key'): MemorySubject | null {
  const key = clip(ctx.config[keyField], 80)
  if (ctx.run?.subject_type === 'contact' && ctx.run.subject_id) return { type: 'contact', id: ctx.run.subject_id, key }
  const id = clip(ctx.config.subjectKey, 200)
  return id ? { type: 'none', id, key } : null
}

const asTurns = (v: unknown): Turn[] =>
  (Array.isArray(v) ? v : [])
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
    .map(t => ({ role: t.role === 'assistant' ? ('assistant' as const) : ('user' as const), text: String(t.text ?? '').slice(0, MAX_TURN_CHARS), at: String(t.at ?? '') }))
    .filter(t => t.text)

export async function loadMemory(s: MemorySubject): Promise<Memory> {
  const r = await outreachPool().query(`SELECT summary, turns FROM workflow_memory WHERE subject_type = $1 AND subject_id = $2 AND key = $3`, [s.type, s.id, s.key])
  const row = r.rows?.[0] as { summary?: string | null; turns?: unknown } | undefined
  return { summary: row?.summary ?? '', turns: asTurns(row?.turns) }
}

async function saveMemory(s: MemorySubject, m: Memory): Promise<void> {
  await outreachPool().query(
    `INSERT INTO workflow_memory (subject_type, subject_id, key, summary, turns, updated_at) VALUES ($1, $2, $3, $4, $5::jsonb, now())
     ON CONFLICT (subject_type, subject_id, key) DO UPDATE SET summary = EXCLUDED.summary, turns = EXCLUDED.turns, updated_at = now()`,
    [s.type, s.id, s.key, m.summary || null, JSON.stringify(m.turns)]
  )
}

/** The summary updated with turns that fall out of the window: one cheap gateway call; if it fails, a plain digest, so nothing is lost silently. */
export async function foldSummary(summary: string, old: Turn[]): Promise<string> {
  const lines = old.map(t => `${t.role === 'user' ? 'Customer' : 'Assistant'}: ${t.text}`).join('\n')
  try {
    const out = clip(
      await ask({
        system: `You keep a short running memory of a customer conversation. Merge the new messages into the summary: keep names, orders, preferences, promises and open questions; drop small talk. Plain text, at most 600 characters. ${DATA_RULE}\nReply with the new summary only.`,
        user: `Current summary:\n${asData(summary || '(none)', 'summary')}\nNew messages:\n${asData(lines, 'messages')}`,
        maxTokens: 300,
        hint: 'fast',
      }),
      MAX_SUMMARY
    )
    if (out) return out
  } catch {
    /* fall through to the digest */
  }
  return clip(`${summary} ${old.map(t => `${t.role === 'user' ? 'Customer' : 'Assistant'}: ${clip(t.text, 120)}`).join(' | ')}`, MAX_SUMMARY)
}

/** Adds turns; past `keep` turns the oldest are folded into the summary. Saves and returns the memory. */
export async function appendTurns(s: MemorySubject, add: { role: 'user' | 'assistant'; text: string }[], keep: number, now = new Date(), base?: Memory): Promise<Memory> {
  const cur = base ?? (await loadMemory(s))
  const turns = [...cur.turns, ...add.map(t => ({ role: t.role, text: t.text.trim().slice(0, MAX_TURN_CHARS), at: now.toISOString() })).filter(t => t.text)]
  let summary = cur.summary
  let kept = turns
  if (turns.length > keep) {
    const old = turns.slice(0, turns.length - keep)
    kept = turns.slice(turns.length - keep)
    summary = await foldSummary(summary, old)
  }
  const next = { summary, turns: kept }
  await saveMemory(s, next)
  return next
}

/** The memory as text for a prompt. */
export const memoryText = (m: Memory): string =>
  [m.summary ? `Earlier in the conversation: ${m.summary}` : '', ...m.turns.map(t => `${t.role === 'user' ? 'Customer' : 'Assistant'}: ${t.text}`)].filter(Boolean).join('\n')

const failed = (error: string) => ({ kind: 'next' as const, port: 'error', output: { ok: false, error } })

const memoryRead: NodeExecutor = {
  async execute(ctx) {
    const s = memorySubject(ctx)
    if (!s) return failed('no_subject')
    try {
      const m = await loadMemory(s)
      const recent = m.turns.slice(-keepOf(ctx.config.turns, 10))
      return { kind: 'next', port: 'out', output: { ok: true, found: !!(m.summary || m.turns.length), summary: m.summary, turns: recent, text: memoryText({ summary: m.summary, turns: recent }) } }
    } catch (e) {
      return failed(errText(e))
    }
  },
}

const memoryWrite: NodeExecutor = {
  async execute(ctx) {
    const s = memorySubject(ctx)
    if (!s) return failed('no_subject')
    try {
      if (ctx.config.clear === true || ctx.config.clear === 'true') {
        await outreachPool().query(`DELETE FROM workflow_memory WHERE subject_type = $1 AND subject_id = $2 AND key = $3`, [s.type, s.id, s.key])
        return { kind: 'next', port: 'out', output: { ok: true, cleared: true } }
      }
      const text = clip(ctx.config.text, MAX_TURN_CHARS)
      if (!text) return failed('no_text')
      const m = await appendTurns(s, [{ role: ctx.config.role === 'assistant' ? 'assistant' : 'user', text }], keepOf(ctx.config.keepTurns, 10), ctx.now)
      return { kind: 'next', port: 'out', output: { ok: true, turns: m.turns.length, summary: m.summary } }
    } catch (e) {
      return failed(errText(e))
    }
  },
}

const meteredWrite = metered(memoryWrite)

/** Chat Memory Manager: Get messages, Insert a message and Clear memory are the old read and write steps. */
const memoryManager: NodeExecutor = {
  async execute(ctx) {
    const op = ctx.config.operation
    if (op === 'insert') return meteredWrite.execute({ ...ctx, config: { ...ctx.config, clear: false } })
    if (op === 'clear') return meteredWrite.execute({ ...ctx, config: { ...ctx.config, clear: true } })
    return memoryRead.execute(ctx)
  },
}

export const MEMORY_EXECUTORS: Record<string, NodeExecutor> = {
  'memory.read': memoryRead,
  'memory.write': meteredWrite,
  memory_manager: memoryManager,
}
