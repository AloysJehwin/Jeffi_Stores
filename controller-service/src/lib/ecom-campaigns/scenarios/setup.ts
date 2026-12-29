import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { cleanCampaign, createCampaign, getCampaign } from '../campaigns'
import { autoMapping, prepareTable } from '../contacts'
import { createDataset } from '../datasets'
import { broughtBy, readOutcomes, type Brought } from '../outcomes'
import { holds, pauseDays, type Hold } from '../pause'
import { pool, suppressedAmong } from '../suppression'
import { listTemplates } from '../templates'
import type { Campaign, CampaignStatus, Consent } from '../types'
import { readScenario } from './audience'
import { cleanAfter, SCENARIO_KEYS, SCENARIOS, type ScenarioKey } from './catalog'
import { scenarioDatasetId } from './dataset'

// The scenarios as the page shows them, and setting one up: a dataset that holds its people and a draft campaign with
// the ready text. Nothing goes out until somebody switches that campaign on.

const DEFAULTS = { quiet_start: 21, quiet_end: 9, rate_per_minute: 10, daily_limit: 50, require_consent: false }

export interface ScenarioPerson {
  name: string | null
  email: string | null
  phone: string | null
  company: string | null
  city: string | null
  consent: Consent
  /** On the unsubscribe list: gets nothing. */
  unsubscribed: boolean
  written_at: string | null
  /** Why it waits for them; null for whoever has it, or never gets it. */
  hold: Hold | null
}

export interface ScenarioState {
  key: ScenarioKey
  after: number
  template: 'approved' | 'waiting' | 'missing' | null
  campaign: { id: string; status: CampaignStatus; sent: number; opened: number; clicked: number; brought: Brought | null } | null
  people: number
  /** Of those, how many wait for the pause between messages. */
  held: number
  email: number
  whatsapp: number
  error?: string
}

interface Stored extends Omit<NonNullable<ScenarioState['campaign']>, 'brought'> {
  scenario: ScenarioKey
}

async function stored(): Promise<{ campaigns: Map<string, Stored>; after: Map<string, number> }> {
  const [c, d] = await Promise.all([
    pool().query(
      `SELECT c.id, c.scenario, c.status, COALESCE(x.sent, 0) AS sent, COALESCE(x.opened, 0) AS opened, COALESCE(x.clicked, 0) AS clicked
         FROM ecom_campaigns c LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent, count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened, count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked
             FROM ecom_campaign_recipients WHERE campaign_id = c.id AND NOT test) x ON true
        WHERE c.scenario IS NOT NULL`
    ),
    pool().query(`SELECT source_ref->>'scenario' AS scenario, source_ref->>'after' AS after FROM ecom_campaign_datasets WHERE source = 'platform' AND source_ref ? 'scenario'`),
  ])
  return { campaigns: new Map(c.rows.map(x => [x.scenario, x])), after: new Map(d.rows.map(x => [x.scenario, Number(x.after)])) }
}

/** Everybody the scenario matches now, as contacts: rows without a usable address or number are left out, like in a run. written_at = it has already reached them. */
async function people(key: ScenarioKey, after: number, campaignId: string | undefined, pause: number) {
  const table = await readScenario(key, after)
  const { contacts } = prepareTable(table, autoMapping(table.headers), 'unknown')
  const gone = await suppressedAmong(contacts.filter(c => c.email_valid).map(c => c.email!), contacts.filter(c => c.phone_valid).map(c => c.phone!))
  const r = campaignId && contacts.length
    ? await pool().query(
        `SELECT destination, min(sent_at) AS at FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test AND status = 'sent' AND destination = ANY($2::text[]) GROUP BY destination`,
        [campaignId, contacts.flatMap(p => [p.email, p.phone]).filter(Boolean)]
      )
    : { rows: [] }
  const at = new Map<string, string>(r.rows.map(x => [x.destination, x.at]))
  const held = await holds(contacts.map(c => ({ email: c.email_valid ? c.email : null, phone: c.phone_valid ? c.phone : null })), pause)
  return contacts.map((c, i) => {
    const unsubscribed = (!!c.email && gone.has(c.email)) || (!!c.phone && gone.has(c.phone))
    const written_at = (c.email && at.get(c.email)) || (c.phone && at.get(c.phone)) || null
    return { ...c, unsubscribed, written_at, hold: unsubscribed || written_at ? null : held[i] }
  })
}

export async function listScenarios(): Promise<ScenarioState[]> {
  const [{ campaigns, after: waits }, templates, outcomes, pause] = await Promise.all([stored(), listTemplates('whatsapp').catch(() => []), readOutcomes(), pauseDays()])
  return Promise.all(
    SCENARIO_KEYS.map(async key => {
      const s = SCENARIOS[key]
      const after = cleanAfter(key, waits.get(key))
      const found = s.whatsapp && templates.find(t => t.slug === s.whatsapp!.slug)
      const c = campaigns.get(key)
      const base = {
        key, after,
        template: !s.whatsapp ? null : !found ? 'missing' as const : found.approved ? 'approved' as const : 'waiting' as const,
        campaign: c ? { id: c.id, status: c.status, sent: c.sent, opened: c.opened, clicked: c.clicked, brought: broughtBy(outcomes, c.id) } : null,
      }
      try {
        const now = (await people(key, after, c?.id, pause)).filter(p => !p.unsubscribed)
        return { ...base, people: now.length, held: now.filter(p => p.hold).length, email: s.email ? now.filter(p => p.email_valid).length : 0, whatsapp: s.whatsapp ? now.filter(p => p.phone_valid && p.consent === 'opted_in').length : 0 }
      } catch (e) {
        console.error(`[ecom-campaigns] scenario ${key}:`, e)
        return { ...base, people: 0, held: 0, email: 0, whatsapp: 0, error: 'Could not read who matches' }
      }
    })
  )
}

/** Who a scenario matches now, with what we know of them. */
export async function scenarioPeople(key: ScenarioKey, given: unknown): Promise<{ after: number; people: ScenarioPerson[] }> {
  const { campaigns, after: waits } = await stored()
  const after = cleanAfter(key, given ?? waits.get(key))
  const now = await people(key, after, campaigns.get(key)?.id, await pauseDays())
  return {
    after,
    people: now.map(p => ({ name: p.name, email: p.email, phone: p.phone, company: p.company, city: p.city, consent: p.consent, unsubscribed: p.unsubscribed, written_at: p.written_at, hold: p.hold })),
  }
}

const link = (path: string) => new URL(path, `${ecomOrigin()}/`).toString()

/** Sets a scenario up (its dataset and a draft campaign), or changes its wait when it is there already. */
export async function setUpScenario(key: ScenarioKey, given: unknown, actor: string | null): Promise<Campaign> {
  const s = SCENARIOS[key]
  const after = cleanAfter(key, given)
  const dataset = await scenarioDatasetId(key)
  if (dataset) await pool().query(`UPDATE ecom_campaign_datasets SET source_ref = source_ref || jsonb_build_object('after', $2::int), updated_at = now() WHERE id = $1`, [dataset, after])
  else await createDataset({ name: `Scenario: ${s.name}`, origin: { source: 'platform', scenario: key, after }, defaultConsent: 'unknown', actor })
  const r = await pool().query(`SELECT id FROM ecom_campaigns WHERE scenario = $1`, [key])
  if (r.rows[0]) return (await getCampaign(r.rows[0].id))!
  const { path: emailPath, ...email } = s.email ?? { path: '' }
  const { path: waPath, ...whatsapp } = s.whatsapp ?? { path: '' }
  const step = {
    ...(s.email ? { email: { ...email, ctaUrl: link(emailPath) } } : {}),
    ...(s.whatsapp ? { whatsapp: { ...whatsapp, buttonUrl: link(waPath) } } : {}),
  }
  return createCampaign(cleanCampaign({ ...DEFAULTS, name: s.name, kind: 'drip', steps: [step] }), actor, key)
}
