import { getAgent } from '../../agent/skill/store'
import { outreachPool } from '../../db'
import type { AgentStatus } from '../../agent/skill/store'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface PickedAgent {
  /** What the node's config calls it: the slug (or the id). Also the router's exit name. */
  ref: string
  id: string
  status: AgentStatus
  title: string
  description: string
  inputs: Record<string, import('../../agent/types').InputSpec>
}

/** The cleaned list a multi-agent field holds. */
export const agentRefs = (v: unknown, max = 8): string[] => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim()))].slice(0, max)

/** The stored id of an agent named by id or by slug (the flagship's); null when no agent has the slug. */
export async function agentIdOf(ref: string): Promise<string | null> {
  if (UUID.test(ref)) return ref
  const r = await outreachPool().query(`SELECT id FROM outreach_skills WHERE slug = $1 AND tenant_id IS NULL AND archived_at IS NULL ORDER BY created_at LIMIT 1`, [ref])
  return (r.rows[0]?.id as string | undefined) ?? null
}

/** An agent by slug (the flagship's) or id; null when it is gone or archived. */
export async function resolveAgent(ref: string): Promise<PickedAgent | null> {
  const id = await agentIdOf(ref)
  if (!id) return null
  const a = await getAgent(id)
  if (!a || a.archived) return null
  const meta = a.resolved.skill.meta
  return { ref, id, status: a.status, title: meta.title, description: meta.description ?? '', inputs: meta.inputs }
}
