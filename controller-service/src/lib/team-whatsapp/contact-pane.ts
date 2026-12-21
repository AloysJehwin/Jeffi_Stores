import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { showcaseUrl } from '@/lib/showcase/host'
import { normalizeTurns } from '@controller/lib/outreach/turns'
import type { TeamWaContactPane } from './types'

// The side pane of a Team WhatsApp chat: the outreach contact, the latest call and the Showcase site.

type Row = Record<string, any>
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())

/** Flags as name → value (the stored shape is {name: {value, at, callId}}). */
function flagValues(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(
    Object.entries(raw as Row).map(([k, v]) => [k, v && typeof v === 'object' && 'value' in v ? (v as Row).value : v])
  )
}

function siteUrl(s: Row): string | null {
  if (s.status !== 'live') return null
  return s.custom_domain ? `https://${s.custom_domain}` : showcaseUrl(s.slug)
}

export async function contactPane(contactId: string): Promise<TeamWaContactPane | null> {
  const pool = controlPlanePool()
  const c = (await pool.query(`SELECT * FROM outreach_contacts WHERE id = $1`, [contactId])).rows[0] as Row | undefined
  if (!c) return null
  const [call, site] = await Promise.all([
    pool
      .query(
        `SELECT id, started_at, duration_s, outcome, summary, transcript FROM outreach_calls
          WHERE contact_id = $1 ORDER BY COALESCE(started_at, created_at) DESC LIMIT 1`,
        [contactId]
      )
      .then(r => r.rows[0] as Row | undefined),
    c.showcase_site_id
      ? pool.query(`SELECT id, slug, status, custom_domain FROM showcase_sites WHERE id = $1`, [c.showcase_site_id]).then(r => r.rows[0] as Row | undefined)
      : Promise.resolve(undefined),
  ])
  return {
    contactId: c.id,
    businessName: c.business_name ?? null,
    ownerName: c.owner_name ?? null,
    category: c.category ?? null,
    city: c.city ?? null,
    language: c.language ?? null,
    status: c.status,
    consentWhatsappAt: iso(c.consent_whatsapp_at),
    optedOutAt: iso(c.opted_out_at),
    flags: flagValues(c.flags),
    lastCall: call
      ? {
          id: call.id,
          startedAt: iso(call.started_at),
          durationS: call.duration_s == null ? null : Number(call.duration_s),
          outcome: call.outcome ?? null,
          summary: call.summary ?? null,
          transcript: normalizeTurns(call.transcript, 200).map(t => ({ role: t.role, text: t.text })),
        }
      : null,
    showcase: c.showcase_site_id ? { siteId: c.showcase_site_id, url: site ? siteUrl(site) : null } : null,
    href: `/workflows/contacts/${c.id}`,
  }
}
