// @vitest-environment node
//
// DB-backed (jeffi_test): one pause per person over campaigns, setup reminders, Outreach and support, and what it does to
// a campaign, its later steps and the reminders. Nothing is sent: delivery is mocked.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'

const m = vi.hoisted(() => ({ deliver: vi.fn(), reminder: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', async o => ({ ...(await o<any>()), getFeatureFlags: async () => ({ whatsappEnabled: true, smsEnabled: true }) }))
vi.mock('@controller/lib/ecom-campaigns/templates', async o => ({ ...(await o<any>()), findTemplate: async () => ({ approved: true }) }))
vi.mock('@controller/lib/ecom-campaigns/send', async o => ({ ...(await o<any>()), deliver: m.deliver }))
vi.mock('@/lib/shared/ecom-emails', async o => ({ ...(await o<any>()), sendOnboardingReminderEmail: m.reminder }))

describe.skipIf(!API_DB_ENABLED)('one pause per person (real DB)', () => {
  let cp: any
  let pause: typeof import('@controller/lib/ecom-campaigns/pause')
  let engine: typeof import('@controller/lib/ecom-campaigns/engine')
  const tag = crypto.randomBytes(3).toString('hex')
  const digits = String(crypto.randomInt(10_000, 99_999))
  const mail = (who: string) => `apitest-pause-${who}-${tag}@jeffi.test`
  const phone = (n: number) => `+9190${digits}${String(n).padStart(3, '0')}`
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  const until = (h: { until: string | null } | null) => h && (h.until === null ? 'open' : Math.round((new Date(h.until).getTime() - Date.now()) / 86_400_000))
  const ids = { owners: [] as string[], datasets: [] as string[], segments: [] as string[], campaigns: [] as string[], leads: [] as string[], talks: [] as string[] }

  const owner = async (who: string, o: { phone?: string; draftPhone?: string; idleDays?: number } = {}) => {
    const r = await cp.query(`INSERT INTO owners (email, name, phone, created_at) VALUES ($1, $2, $3, now() - interval '20 days') RETURNING id`, [mail(who), who, o.phone ?? null])
    ids.owners.push(r.rows[0].id)
    if (o.draftPhone || o.idleDays)
      await cp.query(`INSERT INTO onboarding_drafts (owner_id, data, status, created_at, updated_at) VALUES ($1, $2::jsonb, 'draft', $3, $3)`, [r.rows[0].id, JSON.stringify({ contact: { phone: o.draftPhone } }), ago(o.idleDays ?? 20)])
    return r.rows[0].id as string
  }
  const campaign = async (name: string, steps: unknown[] = [], segment: string | null = null) => {
    const r = await cp.query(`INSERT INTO ecom_campaigns (name, status, segment_id, steps, rate_per_minute, quiet_start, quiet_end) VALUES ($1, 'running', $2, $3::jsonb, 100, 0, 0) RETURNING id`, [`${name} ${tag}`, segment, JSON.stringify(steps)])
    ids.campaigns.push(r.rows[0].id)
    return r.rows[0].id as string
  }
  const sent = (campaignId: string, channel: string, to: string, days: number, o: { test?: boolean; bounced?: boolean } = {}) =>
    cp.query(
      `INSERT INTO ecom_campaign_recipients (campaign_id, channel, destination, status, token, sent_at, test, bounced_at) VALUES ($1, $2, $3, 'sent', $4, $5, $6, $7)`,
      [campaignId, channel, to, crypto.randomBytes(12).toString('hex'), ago(days), !!o.test, o.bounced ? ago(days) : null]
    )
  const list = async (contacts: { email?: string; phone?: string }[]) => {
    const d = await cp.query(`INSERT INTO ecom_campaign_datasets (name, source) VALUES ($1, 'manual') RETURNING id`, [`List ${tag}`])
    ids.datasets.push(d.rows[0].id)
    for (const [i, c] of contacts.entries())
      await cp.query(
        `INSERT INTO ecom_campaign_contacts (dataset_id, row_key, name, email, email_valid, phone, phone_valid, consent) VALUES ($1, $2, 'Asha', $3, $4, $5, $6, 'opted_in')`,
        [d.rows[0].id, `r${i}`, c.email ?? null, !!c.email, c.phone ?? null, !!c.phone]
      )
    const s = await cp.query(`INSERT INTO ecom_campaign_segments (name, dataset_ids) VALUES ($1, $2) RETURNING id`, [`Segment ${tag}`, [d.rows[0].id]])
    ids.segments.push(s.rows[0].id)
    return s.rows[0].id as string
  }
  const lead = async (to: string, direction: 'in' | 'out', status: string, days: number) => {
    const c = await cp.query(`INSERT INTO outreach_contacts (program, phone, source) VALUES ($1, $2, 'test') RETURNING id`, [`apitest-${tag}`, to])
    ids.leads.push(c.rows[0].id)
    await cp.query(`INSERT INTO outreach_messages (contact_id, direction, status, created_at) VALUES ($1, $2, $3, $4)`, [c.rows[0].id, direction, status, ago(days)])
  }
  const talk = async (who: string, status: string, ownerWrote: number, last = ownerWrote) => {
    const r = await cp.query(
      `INSERT INTO owner_support_conversations (channel, contact_email, status, reply_token, last_owner_message_at, last_message_at) VALUES ('email', $1, $2, $3, $4, $5) RETURNING id`,
      [mail(who), status, crypto.randomBytes(12).toString('hex'), ago(ownerWrote), ago(last)]
    )
    ids.talks.push(r.rows[0].id)
  }
  const back = (campaignId: string, days: number) => cp.query(`UPDATE ecom_campaign_recipients SET sent_at = sent_at - make_interval(days => $2::int) WHERE campaign_id = $1`, [campaignId, days])
  const run = async (id: string) => {
    const { getCampaign } = await import('@controller/lib/ecom-campaigns/campaigns')
    return engine.runCampaign((await getCampaign(id))!, 100, Date.now() + 20_000)
  }
  const told = () => m.deliver.mock.calls.map(c => `${c[0]} ${c[2]}`).sort()

  let other: string
  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    pause = await import('@controller/lib/ecom-campaigns/pause')
    engine = await import('@controller/lib/ecom-campaigns/engine')
    other = await campaign('Other')
  })
  beforeEach(() => {
    m.deliver.mockReset().mockResolvedValue({ status: 'sent' })
    m.reminder.mockReset().mockResolvedValue(undefined)
  })
  afterAll(async () => {
    if (!cp) return
    const drop = (table: string, col: string, of: string[]) => cp.query(`DELETE FROM ${table} WHERE ${col} = ANY($1::uuid[])`, [of])
    await drop('ecom_campaigns', 'id', ids.campaigns)
    await drop('ecom_campaign_segments', 'id', ids.segments)
    await drop('ecom_campaign_datasets', 'id', ids.datasets)
    await drop('outreach_messages', 'contact_id', ids.leads)
    await drop('outreach_contacts', 'id', ids.leads)
    await drop('owner_support_conversations', 'id', ids.talks)
    await drop('onboarding_reminders', 'owner_id', ids.owners)
    await drop('onboarding_drafts', 'owner_id', ids.owners)
    await drop('owners', 'id', ids.owners)
    await cp.query(`DELETE FROM platform_automations WHERE key = 'message_pause'`)
    await endPool()
  })

  it('counts every automatic message on any address of the person, and talks with us', async () => {
    await sent(other, 'email', mail('mailed'), 1)
    await sent(other, 'email', mail('longago'), 4)
    await sent(other, 'email', mail('tested'), 1, { test: true })
    await sent(other, 'email', mail('bounced'), 1, { bounced: true })
    // A number that stands only in the setup draft, as typed there.
    await owner('draft', { draftPhone: `90${digits} 001` })
    await sent(other, 'whatsapp', phone(1), 2)
    const reminded = await owner('reminded')
    await cp.query(`INSERT INTO onboarding_reminders (owner_id, reminder_number, draft_updated_at, token, sent_at) VALUES ($1, 1, now(), $2, $3)`, [reminded, crypto.randomBytes(12).toString('hex'), ago(1)])
    await lead(phone(2), 'out', 'delivered', 1)
    await lead(phone(3), 'out', 'failed', 1)
    await lead(phone(4), 'in', 'received', 5)
    await talk('open', 'open', 20)
    await talk('answered', 'pending', 9, 6)
    await talk('closed', 'resolved', 5)
    await talk('over', 'resolved', 8)
    const who = ['mailed', 'longago', 'tested', 'bounced', 'draft', 'reminded', 'open', 'answered', 'closed', 'over'].map(w => ({ email: mail(w), phone: null }))
    const h = await pause.holds([...who, ...[2, 3, 4].map(n => ({ email: null, phone: phone(n) }))], 3)
    expect(h.map(x => x && [x.reason, until(x)])).toEqual([
      ['message', 2], null, null, null, ['message', 1], ['message', 2], ['support', 'open'], ['answered', 1], ['answered', 2], null,
      ['message', 2], null, ['answered', 2],
    ])
  })

  it('takes the days from the setting', async () => {
    expect(await pause.pauseDays()).toBe(3)
    await pause.setPauseDays(1, 'test@jeffi.test')
    expect(await pause.pauseDays()).toBe(1)
    await cp.query(`DELETE FROM platform_automations WHERE key = 'message_pause'`)
  })

  it('keeps a campaign open for those it holds, but not for a talk that has no end', async () => {
    await sent(other, 'email', mail('waits'), 1)
    await talk('talking', 'open', 1)
    // The second one shares the first one's address, the last one its number.
    const segment = await list([{ email: mail('free'), phone: phone(10) }, { email: mail('free') }, { email: mail('waits') }, { email: mail('talking') }, { email: mail('partner'), phone: phone(10) }])
    const id = await campaign('Broadcast', [{ id: 'a', delayHours: 0, when: 'all', email: { subject: 's', body: 'b' } }], segment)
    const dry = (await engine.dryRun(id)).first[0]
    expect(dry).toMatchObject({ reachable: 5, held: 2, eligible: 2, duplicates: 1 })
    expect(await run(id)).toMatchObject({ sent: 1, skipped: 1 })
    expect(told()).toEqual([`email ${mail('free')}`])
    const again = await run(id)
    expect([again.sent, again.completed]).toEqual([0, undefined])
    await back(other, 3)
    await back(id, 3)
    m.deliver.mockClear()
    const last = await run(id)
    expect(told()).toEqual([`email ${mail('partner')}`, `email ${mail('waits')}`])
    expect(last.completed).toBe(true)
  })

  it('counts an email and a WhatsApp of one step as one message, and lets the next step wait', async () => {
    const segment = await list([{ email: mail('both'), phone: phone(20) }])
    const wa = { slug: 'merchants/owner_checkin', vars: {} }
    const id = await campaign('Drip', [{ id: 'a', delayHours: 0, when: 'all', email: { subject: 's', body: 'b' }, whatsapp: wa }, { id: 'b', delayHours: 24, when: 'all', email: { subject: 't', body: 'b' } }], segment)
    expect((await run(id)).sent).toBe(2)
    await back(id, 2)
    expect(await run(id)).toMatchObject({ sent: 0 })
    await back(id, 2)
    expect(await run(id)).toMatchObject({ sent: 1 })
  })

  it('holds the setup reminders back too', async () => {
    const { runOnboardingReminders } = await import('@controller/lib/onboarding-reminders/run')
    const day = new Date()
    day.setUTCHours(8, 0, 0, 0)
    const id = await owner('setup', { idleDays: 2 })
    const got = async () => (await cp.query(`SELECT count(*)::int AS n FROM onboarding_reminders WHERE owner_id = $1`, [id])).rows[0].n
    await sent(other, 'email', mail('setup'), 1)
    await runOnboardingReminders(day)
    expect(await got()).toBe(0)
    await back(other, 3)
    await runOnboardingReminders(day)
    expect(await got()).toBe(1)
  })
})
