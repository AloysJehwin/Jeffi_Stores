import 'server-only'
import type { Period } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { outreachSystemEmail } from '@/lib/auth/system-owners'
import { inIst } from '@controller/lib/overviews/ecom-platform'
import type { Way } from './model'
import { wayOf, type SignUpFacts } from './way'

// Who signed up in these days, and which way each of them came (way.ts).

const isStaff = (o: string) => `EXISTS (SELECT 1 FROM controller_users cu WHERE lower(cu.email) = lower(${o}.email))`

/** Neither us nor somebody who only has a Showcase site. */
const NEW_OWNERS = `
  SELECT o.id::text AS id FROM owners o
   WHERE ${inIst('o.created_at', 1, 2)} AND lower(o.email) <> lower($3::text) AND NOT ${isStaff('o')}
     AND (NOT (EXISTS (SELECT 1 FROM showcase_sites s WHERE s.owner_id = o.id) OR EXISTS (SELECT 1 FROM outreach_contacts k WHERE k.claimed_owner_id = o.id))
       OR EXISTS (SELECT 1 FROM onboarding_drafts d WHERE d.owner_id = o.id)
       OR EXISTS (SELECT 1 FROM store_previews p WHERE p.taken_by = o.id)
       OR EXISTS (SELECT 1 FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id WHERE ot.owner_id = o.id AND 'store' = ANY(t.service_types)))`

export async function newOwners(p: Period): Promise<string[]> {
  const r = await controlPlanePool().query(NEW_OWNERS, [p.from, p.to, outreachSystemEmail()])
  return r.rows.map((x: { id: string }) => x.id)
}

// Calls, messages and mails count when they were before the account: afterwards we may call our own customers.
const FACTS = `
  SELECT o.id::text AS id, p.id IS NOT NULL AS took, p.source, COALESCE(p.mailed, false) AS preview_mailed,
         COALESCE(k.called, false) AS called, COALESCE(k.whatsapp, false) AS whatsapp,
         (a.gclid IS NOT NULL OR a.gbraid IS NOT NULL OR a.wbraid IS NOT NULL) AS google_click, a.utm,
         EXISTS (SELECT 1 FROM owner_referrals f JOIN partners pa ON pa.owner_id = f.referrer_owner_id WHERE f.referred_owner_id = o.id AND f.status <> 'void') AS partner,
         EXISTS (SELECT 1 FROM outreach_mail_threads t JOIN outreach_mails m ON m.thread_id = t.id LEFT JOIN outreach_shops s ON s.id = t.shop_id
                  WHERE NOT t.is_test AND m.sent_at < o.created_at AND (t.address = lower(o.email) OR s.email = lower(o.email) OR s.phone = o.phone)) AS mailed,
         EXISTS (SELECT 1 FROM ecom_campaign_recipients r WHERE NOT r.test AND r.status = 'sent' AND r.sent_at < o.created_at AND lower(r.destination) IN (lower(o.email), o.phone)) AS campaign
    FROM owners o
    LEFT JOIN owner_attribution a ON a.owner_id = o.id
    LEFT JOIN LATERAL (
      SELECT v.id, v.source, EXISTS (SELECT 1 FROM outreach_mail_threads t JOIN outreach_mails m ON m.thread_id = t.id
                                      WHERE NOT t.is_test AND m.sent_at IS NOT NULL AND split_part(t.preview_url, '/store-preview/', 2) = v.token) AS mailed
        FROM store_previews v WHERE v.taken_by = o.id ORDER BY v.taken_at LIMIT 1) p ON true
    LEFT JOIN LATERAL (
      SELECT bool_or(EXISTS (SELECT 1 FROM outreach_calls c WHERE c.contact_id = k.id AND c.direction = 'outbound' AND c.started_at < o.created_at)) AS called,
             bool_or(EXISTS (SELECT 1 FROM outreach_messages m WHERE m.contact_id = k.id AND COALESCE(m.status, '') NOT IN ('captured', 'failed') AND m.created_at < o.created_at)) AS whatsapp
        FROM outreach_contacts k
       WHERE k.kind = 'lead' AND (k.phone = o.phone OR k.claimed_owner_id = o.id OR lower(k.extra->>'email') = lower(o.email))) k ON true
   WHERE o.id = ANY($1::uuid[])`

interface Row {
  id: string
  took: boolean
  source: string | null
  preview_mailed: boolean
  called: boolean
  whatsapp: boolean
  google_click: boolean
  utm: SignUpFacts['utm']
  partner: boolean
  mailed: boolean
  campaign: boolean
}

/** The way each of these owners came. */
export async function waysOf(owners: (string | null)[]): Promise<Map<string, Way>> {
  const ids = [...new Set(owners.filter((id): id is string => !!id))]
  if (!ids.length) return new Map()
  const r = await controlPlanePool().query<Row>(FACTS, [ids])
  return new Map(
    r.rows.map(o => [
      o.id,
      wayOf({
        partner: o.partner, preview: o.took ? { source: o.source, mailed: o.preview_mailed } : null, called: o.called, whatsapp: o.whatsapp, mailed: o.mailed,
        googleClick: !!o.google_click, utm: o.utm, campaign: o.campaign,
      }),
    ])
  )
}
