import { decryptToken, encryptToken } from '@/lib/crypto/token-cipher'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { WorkflowError } from './store'
import type { WorkflowActor } from './types'

export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/

export interface WorkflowSecretRow {
  id: string
  name: string
  hint: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const toRow = (x: any): WorkflowSecretRow => ({ id: x.id, name: x.name, hint: x.hint ?? null, created_by: x.created_by ?? null, created_at: iso(x.created_at), updated_at: iso(x.updated_at) })
const COLS = 'id, name, hint, created_by, created_at, updated_at'

/** Never returns the value. */
export async function listSecrets(): Promise<WorkflowSecretRow[]> {
  const r = await outreachPool().query(`SELECT ${COLS} FROM workflow_secrets ORDER BY name`)
  return (r.rows ?? []).map(toRow)
}

export async function upsertSecret(name: string, value: string, actor: WorkflowActor): Promise<WorkflowSecretRow> {
  const n = String(name ?? '').trim()
  if (!SECRET_NAME.test(n)) throw new WorkflowError('A secret name is capital letters, digits and underscores, starting with a letter (e.g. N8N_TOKEN)', 400)
  const v = typeof value === 'string' ? value : ''
  if (v.length < 1 || v.length > 4000) throw new WorkflowError('A secret value is 1 to 4000 characters', 400)
  const hint = v.length >= 8 ? `••••${v.slice(-4)}` : '••••'
  const r = await outreachPool().query(
    `INSERT INTO workflow_secrets (name, value_enc, hint, created_by) VALUES ($1, $2, $3, $4)
     ON CONFLICT (name) DO UPDATE SET value_enc = EXCLUDED.value_enc, hint = EXCLUDED.hint, updated_at = now()
     RETURNING ${COLS}`,
    [n, encryptToken(v), hint, actor.label]
  )
  await recordEvent(null, 'workflow_secret_saved', { actor: actor.label, data: { name: n } }).catch(() => {})
  return toRow(r.rows[0])
}

export async function deleteSecret(id: string, actor: WorkflowActor): Promise<boolean> {
  const r = await outreachPool().query(`DELETE FROM workflow_secrets WHERE id = $1 RETURNING name`, [id])
  if (!r.rows?.length) return false
  await recordEvent(null, 'workflow_secret_deleted', { actor: actor.label, data: { name: r.rows[0].name } }).catch(() => {})
  return true
}

/** Plain values by name; a missing name or one that will not decrypt is simply absent. */
export async function resolveSecrets(names: string[]): Promise<Record<string, string>> {
  const wanted = [...new Set(names.filter(n => SECRET_NAME.test(n)))]
  if (!wanted.length) return {}
  const r = await outreachPool().query(`SELECT name, value_enc FROM workflow_secrets WHERE name = ANY($1::text[])`, [wanted])
  const out: Record<string, string> = {}
  for (const row of r.rows ?? []) {
    try {
      out[row.name] = decryptToken(row.value_enc)
    } catch {
      /* absent */
    }
  }
  return out
}
