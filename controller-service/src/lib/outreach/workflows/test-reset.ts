import { outreachPool } from '../db'
import { normalizePhone } from '../phone'
import { maskPhone } from '../agent/guards'
import { eraseContact } from '../erase'
import { WorkflowError } from './store'
import { isTestRecipient } from './test-numbers'
import type { WorkflowSettings } from './types'

export interface TestResetResult {
  phone: string
  contacts: number
  runs: number
  sitesDeleted: number
  recordings: number
  images: number
  suppressionLifted: boolean
}

/** Wipes everything kept about a test number (every program's lead row, runs, Showcase, memory, suppression) so the next test starts fresh. */
export async function resetTestNumber(phone: string, settings: WorkflowSettings | null | undefined, actor: string): Promise<TestResetResult> {
  const e164 = normalizePhone(phone)
  if (!e164 || !(await isTestRecipient(e164, settings))) throw new WorkflowError('This number is not on the workflow\'s or the program\'s test list.', 400)
  const pool = outreachPool()
  const ids = (await pool.query(`SELECT id FROM outreach_contacts WHERE phone = $1`, [e164])).rows.map(r => r.id as string)
  const runs = ids.length
    ? Number(
        (
          await pool.query(
            `SELECT count(*)::int AS n FROM workflow_runs WHERE (subject_type = 'contact' AND subject_id = ANY($1::text[])) OR id IN (SELECT workflow_run_id FROM outreach_calls WHERE contact_id = ANY($1::uuid[]) AND workflow_run_id IS NOT NULL)`,
            [ids]
          )
        ).rows[0]?.n ?? 0
      )
    : 0
  const out = { contacts: 0, sitesDeleted: 0, recordings: 0, images: 0 }
  for (const id of ids) {
    const r = await eraseContact(id, actor)
    if (!r) continue
    out.contacts++
    if (r.siteDeleted) out.sitesDeleted++
    out.recordings += r.recordings
    out.images += r.images
  }
  const lifted = await pool.query(`DELETE FROM outreach_suppressions WHERE phone = $1`, [e164])
  console.info(`[outreach] ${actor} reset test number ${maskPhone(e164)}: ${out.contacts} contact(s), ${runs} run(s)`)
  return { phone: e164, ...out, runs, suppressionLifted: (lifted.rowCount ?? 0) > 0 }
}
