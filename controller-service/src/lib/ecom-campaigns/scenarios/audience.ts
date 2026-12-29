import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { FLAGSHIP_TENANT_ID } from '@/lib/payments/wallet'
import type { Table } from '@controller/lib/outreach/list-sync'
import { WIZARD_STEPS } from '@controller/app/(ecom)/ecom/onboard/steps'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { signupAccess } from '@controller/lib/region/signup-countries'
import { countryName } from '@jeffi/i18n'
import { REAL_OWNER as REAL } from '../people'
import { toTable } from '../sources'
import { pool } from '../suppression'
import { inHours, type ScenarioKey } from './catalog'
import { readShops, type ShopState } from './shops'

// Who each scenario matches right now, read live: $1 = hours to wait. People who moved on drop out by themselves, so a
// later step or a late run never reaches them. Our team, merged accounts and the flagship are never in it.

// The number is the one they allowed WhatsApp on, when they did. Most owners' number stands only in their setup draft.
const PERSON = `o.name AS "Name", o.email AS "Email", COALESCE(o.whatsapp_opt_in_phone, o.phone, d.data->'contact'->>'phone', '') AS "Phone",
         CASE WHEN o.whatsapp_opt_in_at IS NOT NULL THEN 'yes' ELSE '' END AS "Consent", COALESCE(d.data->'contact'->>'city', '') AS "City",
         COALESCE(o.preferred_locale, '') AS "Language"`
const NO_WORKSPACE = `NOT EXISTS (SELECT 1 FROM owner_tenants ot WHERE ot.owner_id = o.id)`
const WAITLISTED = `COALESCE(d.data->'region'->>'waitlist', '') = 'true'`
const waited = (at: string) => `${at} <= now() - make_interval(hours => $1::int)`

// A shop and whoever had it first. It is online since its setup finished, as the controller's home page counts it.
const LIVE_SHOP = (more = '') => `
    SELECT ${PERSON}, t.display_name AS "Store", t.id::text AS shop
      FROM tenants t
      JOIN LATERAL (SELECT min(j.updated_at) AS at FROM provisioning_jobs j WHERE j.tenant_id = t.id AND j.status = 'done') live ON live.at IS NOT NULL
      JOIN LATERAL (SELECT ot.owner_id FROM owner_tenants ot WHERE ot.tenant_id = t.id ORDER BY ot.created_at LIMIT 1) f ON true
      JOIN owners o ON o.id = f.owner_id LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND t.id <> $2 AND t.status = 'active' AND 'store' = ANY(t.service_types)
       AND ${waited('live.at')} AND live.at > now() - interval '120 days'${more}
     ORDER BY live.at`
/** Outreach has a trigger for the same thing (outreach/owners/triggers.ts): not on top of that. */
const NOT_TOLD = (event: string) => `
       AND NOT EXISTS (SELECT 1 FROM workflow_runs w WHERE w.source_ref LIKE 'owner:${event}:' || t.id || ':%' AND NOT w.is_test AND w.started_at > now() - interval '30 days')`

const SQL: Record<ScenarioKey, string> = {
  signup_not_started: `
    SELECT ${PERSON}
      FROM owners o LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND d.id IS NULL AND ${NO_WORKSPACE} AND NOT EXISTS (SELECT 1 FROM showcase_sites s WHERE s.owner_id = o.id)
       AND ${waited('o.created_at')} AND o.created_at > now() - interval '60 days'
     ORDER BY o.created_at`,
  setup_unfinished: `
    SELECT ${PERSON}, COALESCE(d.data->>'displayName', '') AS "Store", COALESCE(d.data->>'stepId', '') AS "Step"
      FROM owners o JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND ${NO_WORKSPACE} AND d.status = 'draft' AND NOT ${WAITLISTED}
       AND ${waited('d.updated_at')} AND d.updated_at > now() - interval '60 days'
     ORDER BY d.updated_at`,
  plan_unpaid: `
    SELECT ${PERSON}, t.display_name AS "Store", COALESCE(p.name, '') AS "Plan"
      FROM owners o JOIN owner_tenants ot ON ot.owner_id = o.id JOIN tenants t ON t.id = ot.tenant_id
      LEFT JOIN plans p ON p.id = t.plan_id LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND t.id <> $2 AND (t.status = 'awaiting_payment' OR t.store_request = 'awaiting_payment')
       AND ${waited('t.updated_at')} AND t.updated_at > now() - interval '60 days'
     ORDER BY t.updated_at`,
  country_open: `
    SELECT ${PERSON}, COALESCE(d.data->'region'->>'country', '') AS "Country"
      FROM owners o JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND ${NO_WORKSPACE} AND d.status = 'draft' AND ${WAITLISTED} AND ${waited('d.updated_at')}
     ORDER BY d.updated_at`,
  site_without_shop: `
    SELECT ${PERSON}, COALESCE(NULLIF(s.business->>'name', ''), s.slug) AS "Store", s.slug AS "Website"
      FROM owners o JOIN LATERAL (SELECT * FROM showcase_sites x WHERE x.owner_id = o.id AND x.status = 'live' ORDER BY x.published_at LIMIT 1) s ON true
      LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND ${waited('s.published_at')}
       AND NOT EXISTS (SELECT 1 FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id
                        WHERE ot.owner_id = o.id AND t.status <> 'terminated' AND ('store' = ANY(t.service_types) OR t.store_request IS NOT NULL))
     ORDER BY s.published_at`,
  // Not the ones Outreach made on a call: those belong to its own account until they are claimed.
  site_unpublished: `
    SELECT ${PERSON}, COALESCE(NULLIF(s.business->>'name', ''), s.slug) AS "Store"
      FROM owners o JOIN LATERAL (SELECT * FROM showcase_sites x WHERE x.owner_id = o.id AND x.status = 'draft' AND x.page IS NOT NULL ORDER BY x.updated_at DESC LIMIT 1) s ON true
      LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND ${waited('s.updated_at')} AND s.updated_at > now() - interval '60 days'
       AND NOT EXISTS (SELECT 1 FROM showcase_sites x WHERE x.owner_id = o.id AND x.published_at IS NOT NULL)
     ORDER BY s.updated_at`,
  payments_open: LIVE_SHOP(NOT_TOLD('setup.stalled')),
  shop_empty: LIVE_SHOP(),
  no_order_yet: LIVE_SHOP(NOT_TOLD('store.inactive')),
  first_month: LIVE_SHOP(),
  // Their latest conversation, and only once it is answered: help@ also gets spam, and a mail back to a made-up address harms ours.
  wrote_no_account: `
    SELECT q.contact_name AS "Name", q.contact_email AS "Email", COALESCE(q.subject, '') AS "Subject"
      FROM (SELECT DISTINCT ON (lower(c.contact_email)) c.*, COALESCE(c.last_owner_message_at, c.created_at) AS at
              FROM owner_support_conversations c WHERE COALESCE(c.contact_email, '') <> '' ORDER BY lower(c.contact_email), COALESCE(c.last_owner_message_at, c.created_at) DESC) q
     WHERE q.owner_id IS NULL AND q.channel = 'email' AND ${waited('q.at')} AND q.at > now() - interval '30 days'
       AND EXISTS (SELECT 1 FROM owner_support_messages m WHERE m.conversation_id = q.id AND m.sender = 'admin' AND m.kind = 'message' AND m.created_at >= q.at)
       AND NOT EXISTS (SELECT 1 FROM owners o WHERE lower(o.email) = lower(q.contact_email))
       AND NOT EXISTS (SELECT 1 FROM controller_users cu WHERE lower(cu.email) = lower(q.contact_email))
     ORDER BY q.at`,
  owner_away: `
    SELECT ${PERSON}, t.display_name AS "Store"
      FROM owners o JOIN LATERAL (SELECT x.* FROM owner_tenants ot JOIN tenants x ON x.id = ot.tenant_id
                                   WHERE ot.owner_id = o.id AND x.id <> $2 AND x.status = 'active' AND 'store' = ANY(x.service_types) ORDER BY ot.created_at LIMIT 1) t ON true
      LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND ${waited('t.created_at')}
       AND NOT EXISTS (SELECT 1 FROM auth_sessions a WHERE a.principal_type = 'owner' AND a.principal_id = o.id AND NOT ${waited('a.last_seen_at')})
     ORDER BY t.created_at`,
  store_ended: `
    SELECT ${PERSON}, t.display_name AS "Store"
      FROM owners o JOIN LATERAL (SELECT x.* FROM owner_tenants ot JOIN tenants x ON x.id = ot.tenant_id
                                   WHERE ot.owner_id = o.id AND x.id <> $2 AND x.status = 'terminated' AND 'store' = ANY(x.service_types)
                                     AND x.subscription_status IN ('cancelled', 'expired', 'completed')
                                   ORDER BY x.updated_at DESC LIMIT 1) t ON true
      LEFT JOIN onboarding_drafts d ON d.owner_id = o.id
     WHERE ${REAL} AND ${waited('t.updated_at')} AND t.updated_at > now() - interval '180 days'
       AND NOT EXISTS (SELECT 1 FROM owner_tenants ot JOIN tenants x ON x.id = ot.tenant_id WHERE ot.owner_id = o.id AND x.status NOT IN ('terminated', 'rejected'))
     ORDER BY t.updated_at`,
}

/** What decides it beyond the query: only the shop's own database knows (shops.ts). */
const SHOP_TEST: Partial<Record<ScenarioKey, (s: ShopState) => boolean>> = {
  payments_open: s => s.needsPayments,
  shop_empty: s => s.needsProducts,
  no_order_yet: s => s.readyToSell && !s.ordered,
}

const stepLabel = (key: string) => WIZARD_STEPS.find(s => s.key === key)?.label ?? 'Plan'

/** The people a scenario matches now, as the table a dataset is made from; unread: the rows of shops that can't be read just now. */
export async function readScenario(key: ScenarioKey, after: number): Promise<Table & { unread: Table['rows'] }> {
  const sql = SQL[key]
  const r = await pool().query(sql, sql.includes('$2') ? [inHours(key, after), FLAGSHIP_TENANT_ID] : [inHours(key, after)])
  let rows = r.rows.filter(x => !isSystemOwnerEmail(x.Email))
  if (key === 'setup_unfinished') rows = rows.map(x => ({ ...x, Step: stepLabel(x.Step) }))
  if (key === 'country_open') {
    const intl = await intlSignupsEnabled()
    rows = rows.filter(x => signupAccess(x.Country, intl) === 'open').map(x => ({ ...x, Country: countryName(x.Country, 'en') }))
  }
  const test = SHOP_TEST[key]
  let unread: typeof rows = []
  if (test) {
    const shops = await readShops(rows.map(x => x.shop))
    unread = rows.filter(x => !shops.has(x.shop))
    rows = rows.filter(x => shops.has(x.shop) && test(shops.get(x.shop)!))
  }
  const headers = r.fields.map(f => f.name).filter(n => n !== 'shop')
  return { ...toTable(headers, rows), unread: toTable(headers, unread).rows }
}
