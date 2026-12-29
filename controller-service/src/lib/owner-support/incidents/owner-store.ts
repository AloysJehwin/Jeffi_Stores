import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { IncidentArea, IncidentFile, IncidentStatus, OwnerIncident } from './types'

// The owner's side of incidents, for the portal: only their own reports and what they added, never the team's notes,
// files or who works on it.

const pool = () => controlPlanePool()
type Row = Record<string, any>
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())

/**
 * The owner a report names, as SQL over the report row `r`: the signed-in owner of a Help chat, the verified sender of a
 * mail, or the owner whose verified phone is the number they wrote from. KYC numbers and a store's contact details don't
 * count. Stored with the report and checked again on every read.
 */
export const reportOwner = (r: string) => `COALESCE(
    (SELECT c.owner_id FROM owner_support_conversations c WHERE ${r}.source = 'owner' AND ${r}.channel IN ('chat', 'email') AND c.id = ${r}.conversation_id),
    (SELECT o.id FROM owners o WHERE o.phone_verified_at IS NOT NULL AND o.phone = '+' || regexp_replace(COALESCE(
      (SELECT c.contact_phone FROM owner_support_conversations c WHERE ${r}.source = 'owner' AND c.id = ${r}.conversation_id),
      (SELECT t.phone FROM team_wa_conversations t WHERE ${r}.source = 'team' AND t.id = ${r}.conversation_id)), '[^0-9]', '', 'g')))`
const theirs = (r: string, owner: string) => `${r}.owner_id = ${owner} AND ${reportOwner(r)} = ${owner}`

/** The signed-in owner's reports, newest first, with what they added from the portal. */
export async function ownerIncidents(ownerId: string): Promise<OwnerIncident[]> {
  const r = await pool().query(
    `SELECT DISTINCT ON (i.id) i.id, i.number, i.title, i.area, i.status, i.fixed_at, r.reported_at, r.excerpt
       FROM support_incident_reports r JOIN support_incidents i ON i.id = r.incident_id
      WHERE ${theirs('r', '$1')}
      ORDER BY i.id, r.reported_at`,
    [ownerId]
  )
  const ids = r.rows.map(x => String(x.id))
  const adds = ids.length
    ? await pool().query(`SELECT id, incident_id, body, file, created_at FROM support_incident_events WHERE kind = 'owner_note' AND owner_id = $1 AND incident_id = ANY($2::uuid[]) ORDER BY created_at, id`, [ownerId, ids])
    : { rows: [] as Row[] }
  return r.rows
    .map(x => ({
      id: String(x.id),
      number: Number(x.number),
      title: String(x.title),
      area: x.area as IncidentArea,
      status: x.status as IncidentStatus,
      reportedAt: iso(x.reported_at)!,
      fixedAt: iso(x.fixed_at),
      excerpt: x.excerpt ?? null,
      additions: adds.rows.filter(a => String(a.incident_id) === String(x.id)).map(toAddition),
    }))
    .sort((a, b) => (a.reportedAt < b.reportedAt ? 1 : -1))
}

function toAddition(a: Row): OwnerIncident['additions'][number] {
  const f = a.file && typeof a.file === 'object' ? a.file : null
  return {
    id: String(a.id),
    body: a.body ?? null,
    at: iso(a.created_at)!,
    file: f ? { name: String(f.name ?? 'file'), mime: String(f.mime ?? 'application/octet-stream'), size: Number(f.size) || 0 } : null,
  }
}

/** One of the owner's own files on an incident they reported: never the team's files. */
export async function ownerFile(ownerId: string, incidentId: string, eventId: string): Promise<(IncidentFile & { key: string }) | null> {
  const r = await pool().query(
    `SELECT e.file FROM support_incident_events e
      WHERE e.id = $1 AND e.incident_id = $2 AND e.kind = 'owner_note' AND e.owner_id = $3 AND e.file IS NOT NULL
        AND EXISTS (SELECT 1 FROM support_incident_reports r WHERE r.incident_id = e.incident_id AND ${theirs('r', '$3')})`,
    [eventId, incidentId, ownerId]
  )
  const f = r.rows[0]?.file
  return f?.key ? { key: String(f.key), name: String(f.name ?? 'file'), mime: String(f.mime ?? 'application/octet-stream'), size: Number(f.size) || 0 } : null
}

/** How many files the owner already added to this incident. */
export async function ownerFileCount(ownerId: string, incidentId: string): Promise<number> {
  const r = await pool().query(`SELECT count(*)::int AS n FROM support_incident_events WHERE incident_id = $1 AND owner_id = $2 AND kind = 'owner_note' AND file IS NOT NULL`, [incidentId, ownerId])
  return Number(r.rows[0]?.n) || 0
}

/** Whether the owner reported this incident (they may add to it). */
/** Their report on this incident: number, state, and the store it was reported for while that store is still theirs. */
export async function ownerReported(ownerId: string, incidentId: string): Promise<{ number: number; status: IncidentStatus; tenantId: string | null } | null> {
  const r = await pool().query(
    `SELECT i.number, i.status,
            (SELECT r.tenant_id FROM support_incident_reports r
              WHERE r.incident_id = i.id AND ${theirs('r', '$1')}
                AND EXISTS (SELECT 1 FROM owner_tenants ot WHERE ot.owner_id = $1 AND ot.tenant_id = r.tenant_id)
              ORDER BY r.reported_at, r.id LIMIT 1) AS tenant_id
       FROM support_incidents i WHERE i.id = $2 AND EXISTS (SELECT 1 FROM support_incident_reports r WHERE r.incident_id = i.id AND ${theirs('r', '$1')})`,
    [ownerId, incidentId]
  )
  const x = r.rows[0]
  return x ? { number: Number(x.number), status: x.status as IncidentStatus, tenantId: x.tenant_id ? String(x.tenant_id) : null } : null
}
