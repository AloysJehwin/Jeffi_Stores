import 'server-only'
import { z } from 'zod'
import { isDate } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { MARKS_MAX, STORES_MAX, type Goal, type SettingsFault, type TeamMember } from './model'

// The goal and the evening mail (new_store_settings, one row). Nothing is set until somebody types it in; no mail goes
// out before somebody switches it on and names who gets it.

export interface NewStoreSettings {
  goal: Goal | null
  mail: { on: boolean; to: string[] }
}

export async function readSettings(): Promise<NewStoreSettings> {
  const r = await controlPlanePool().query(`SELECT goal, mail_on, mail_to::text[] AS mail_to FROM new_store_settings WHERE id = 1`)
  const s = r.rows[0]
  return { goal: s?.goal ?? null, mail: { on: !!s?.mail_on, to: s?.mail_to ?? [] } }
}

const day = z.string().refine(isDate)
const stores = z.number().int().min(1).max(STORES_MAX)
export const settingsPatch = z
  .object({
    goal: z.object({ from: day, until: day, least: stores, planned: stores, best: stores, marks: z.array(z.object({ day, stores }).strict()).max(MARKS_MAX) }).strict().nullable(),
    mail: z.object({ on: z.boolean(), to: z.array(z.string().uuid()).max(20) }).strict(),
  })
  .partial()
  .strict()
export type SettingsPatch = z.infer<typeof settingsPatch>

export class SettingsError extends Error {
  constructor(public code: SettingsFault) {
    super(`New stores settings refused (${code})`)
    this.name = 'SettingsError'
  }
}

function checked(g: Goal): Goal {
  if (g.until <= g.from) throw new SettingsError('days')
  if (g.least > g.planned || g.planned > g.best) throw new SettingsError('order')
  const marks = [...g.marks].sort((a, b) => a.day.localeCompare(b.day))
  // Inside the time, one a day, and rising to the planned number.
  const wrong = marks.some((m, i) => m.day < g.from || m.day > g.until || m.stores > g.planned || m.day === marks[i - 1]?.day || m.stores < (marks[i - 1]?.stores ?? 0))
  if (wrong) throw new SettingsError('marks')
  return { ...g, marks }
}

/** Who can get the mail: members who can sign in now. */
export async function team(): Promise<TeamMember[]> {
  const r = await controlPlanePool().query(`SELECT id::text AS id, COALESCE(NULLIF(name, ''), email) AS name FROM controller_users WHERE status = 'active' ORDER BY 2`)
  return r.rows
}

export async function saveSettings(patch: SettingsPatch, by: string): Promise<NewStoreSettings> {
  const now = await readSettings()
  const goal = patch.goal === undefined ? now.goal : patch.goal && checked(patch.goal)
  const known = new Set((await team()).map(m => m.id))
  const wanted = patch.mail ?? now.mail
  const mail = { on: wanted.on, to: [...new Set(wanted.to)].filter(id => known.has(id)) }
  if (patch.mail?.on && !mail.to.length) throw new SettingsError('nobody')
  await controlPlanePool().query(
    `INSERT INTO new_store_settings (id, goal, mail_on, mail_to, updated_by, updated_at) VALUES (1, $1::jsonb, $2, $3::uuid[], $4::uuid, now())
     ON CONFLICT (id) DO UPDATE SET goal = EXCLUDED.goal, mail_on = EXCLUDED.mail_on, mail_to = EXCLUDED.mail_to, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [goal ? JSON.stringify(goal) : null, mail.on, mail.to, by]
  )
  return { goal, mail }
}
