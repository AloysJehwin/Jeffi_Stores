import 'server-only'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import { readAddress } from './address'
import type { MailNeed, MailSettings, MailSettingsView, StopReason } from './model'

// How mails to businesses go out (outreach_mail_settings, one row). Nothing does before a person switches it on, and
// live sending needs a mailbox of its own: the account of the order mails is never risked for them.

const DEFAULTS: MailSettings = {
  mode: 'draft', fromName: '', fromAddress: '', postalAddress: '', testAddresses: [], dailyLimit: 20, gapMinutes: 10, stopped: null,
}

export async function mailSettings(db: Queryable = outreachPool()): Promise<MailSettings> {
  const r = await db.query(`SELECT * FROM outreach_mail_settings WHERE id = 1`)
  const s = r.rows[0]
  if (!s) return DEFAULTS
  return {
    mode: s.mode, fromName: s.from_name, fromAddress: s.from_address, postalAddress: s.postal_address, testAddresses: s.test_addresses, dailyLimit: s.daily_limit, gapMinutes: s.gap_minutes,
    stopped: s.stopped_at ? { at: new Date(s.stopped_at).toISOString(), reason: s.stopped_reason as StopReason } : null,
  }
}

/** The mailbox of its own (smtps://user:password@host), a secret set on the server only. */
export const outreachMailbox = (): string | null => process.env.OUTREACH_SMTP_URL?.trim() || null

/** What a mail to a business still needs before one may go out. */
export function missing(s: Pick<MailSettings, 'fromName' | 'fromAddress' | 'postalAddress'>): MailNeed[] {
  const need: MailNeed[] = []
  if (!outreachMailbox()) need.push('mailbox')
  if (!s.fromName.trim()) need.push('fromName')
  if (readAddress(s.fromAddress).fault) need.push('fromAddress')
  if (s.postalAddress.trim().length < 10) need.push('postalAddress')
  return need
}

export async function mailSettingsView(): Promise<MailSettingsView> {
  const s = await mailSettings()
  const r = await outreachPool().query(
    `SELECT count(*)::int AS n FROM outreach_mails m JOIN outreach_mail_threads t ON t.id = m.thread_id WHERE NOT t.is_test AND m.claimed_at > now() - interval '24 hours'`
  )
  return { ...s, needs: missing(s), sentToday: r.rows[0]?.n ?? 0 }
}

export class MailSettingsError extends Error {
  status = 409
  constructor(public code: 'not_ready' | 'test_addresses', public needs: MailNeed[] = []) {
    super(`Mail settings refused (${code})`)
    this.name = 'MailSettingsError'
  }
}

export type MailSettingsPatch = Partial<Omit<MailSettings, 'stopped'>> & { goOn?: true }

export async function saveMailSettings(patch: MailSettingsPatch, admin: { id: string; label: string }): Promise<MailSettingsView> {
  const now = await mailSettings()
  const next = { ...now, ...patch }
  next.testAddresses = [...new Set(next.testAddresses.map(a => readAddress(a)).map(a => {
    if (a.fault) throw new MailSettingsError('test_addresses')
    return a.address
  }))]
  // Switching live on, or taking away what live sending needs.
  const needs = missing(next)
  if (next.mode === 'live' && needs.length) throw new MailSettingsError('not_ready', needs)
  await outreachPool().query(
    `INSERT INTO outreach_mail_settings (id, mode, from_name, from_address, postal_address, test_addresses, daily_limit, gap_minutes, updated_by, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (id) DO UPDATE SET mode = EXCLUDED.mode, from_name = EXCLUDED.from_name, from_address = EXCLUDED.from_address, postal_address = EXCLUDED.postal_address,
       test_addresses = EXCLUDED.test_addresses, daily_limit = EXCLUDED.daily_limit, gap_minutes = EXCLUDED.gap_minutes, updated_by = EXCLUDED.updated_by, updated_at = now(),
       stopped_at = CASE WHEN $9::boolean THEN NULL ELSE outreach_mail_settings.stopped_at END, stopped_reason = CASE WHEN $9::boolean THEN NULL ELSE outreach_mail_settings.stopped_reason END,
       counts_from = CASE WHEN $9::boolean THEN now() ELSE outreach_mail_settings.counts_from END`,
    [next.mode, next.fromName.trim(), next.fromAddress.trim().toLowerCase(), next.postalAddress.trim(), next.testAddresses, next.dailyLimit, next.gapMinutes, admin.id, !!patch.goOn]
  )
  if (next.mode !== now.mode || patch.goOn) await recordEvent(null, 'mail_mode', { actor: admin.label, data: { from: now.mode, to: next.mode, dailyLimit: next.dailyLimit, ...(patch.goOn && { goOn: now.stopped?.reason }) } })
  return mailSettingsView()
}

/** Holds all mails to businesses until a person switches sending on again. */
export async function stopMails(reason: StopReason, data: Record<string, unknown>): Promise<void> {
  const r = await outreachPool().query(`UPDATE outreach_mail_settings SET stopped_at = now(), stopped_reason = $1::text, updated_at = now() WHERE id = 1 AND stopped_at IS NULL`, [reason])
  if (r.rowCount) await recordEvent(null, 'mail_stopped', { actor: 'system', data: { reason, ...data } })
}
