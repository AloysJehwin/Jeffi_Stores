// @vitest-environment node
//
// DB-backed (jeffi_test): what a campaign's messages brought, read from the owners' own rows: which message a sign-up, a
// setup, a payment or a new sign-in counts for, and what counts for none.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('what a campaign brought (real DB)', () => {
  let cp: any
  let outcomes: typeof import('@controller/lib/ecom-campaigns/outcomes')
  const tag = crypto.randomBytes(3).toString('hex')
  const mail = (who: string) => `apitest-out-${who}-${tag}@jeffi.test`
  const first = crypto.randomUUID()
  const second = crypto.randomUUID()
  const coupon = crypto.randomUUID()
  const owners: string[] = []
  const tenants: string[] = []
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

  const owner = async (who: string, days: number) => {
    const r = await cp.query(`INSERT INTO owners (email, name, created_at) VALUES ($1, $2, $3) RETURNING id`, [mail(who), who, ago(days)])
    owners.push(r.rows[0].id)
    return r.rows[0].id as string
  }
  const message = (campaign: string, to: string, days: number, o: { step?: number; clicked?: number; test?: boolean; bounced?: boolean } = {}) =>
    cp.query(
      `INSERT INTO ecom_campaign_recipients (campaign_id, step, channel, destination, status, token, sent_at, clicked_at, test, bounced_at) VALUES ($1, $2, 'email', $3, 'sent', $4, $5, $6, $7, $8)`,
      [campaign, o.step ?? 0, to, crypto.randomBytes(12).toString('hex'), ago(days), o.clicked == null ? null : ago(o.clicked), !!o.test, o.bounced ? ago(days) : null]
    )
  const shop = async (ownerId: string, interval: 'monthly' | 'yearly', planPaise: number, paidDaysAgo: number[]) => {
    const id = crypto.randomUUID()
    tenants.push(id)
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Test Store', 'active', '{store}'::text[])`, [id, `apitest-out-${id.slice(0, 8)}`])
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [ownerId, id])
    const sub = await cp.query(`INSERT INTO billing_subscriptions (tenant_id, razorpay_subscription_id, billing_interval, amount_paise) VALUES ($1, $2, $3, $4) RETURNING id`, [id, `sub_${id.slice(0, 12)}`, interval, planPaise])
    const lines = JSON.stringify([{ kind: 'store_plan', ref: '', label: 'Plan', amountPaise: planPaise }, { kind: 'ad_free', ref: '', label: 'No ads', amountPaise: 9900 }])
    for (const d of paidDaysAgo)
      await cp.query(
        `INSERT INTO billing_charges (tenant_id, subscription_id, razorpay_payment_id, amount_paise, lines, charged_at, period_end) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
        [id, sub.rows[0].id, `pay_${crypto.randomBytes(8).toString('hex')}`, planPaise, lines, ago(d), ago(d - 30)]
      )
    return id
  }
  const visit = (ownerId: string, days: number) =>
    cp.query(`INSERT INTO auth_sessions (principal_type, principal_id, created_at, last_seen_at, expires_at) VALUES ('owner', $1, $2, $2, now() + interval '1 day')`, [ownerId, ago(days)])

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    outcomes = await import('@controller/lib/ecom-campaigns/outcomes')
    await cp.query(`INSERT INTO ecom_campaigns (id, name, status) VALUES ($1, $2, 'running'), ($3, $4, 'running')`, [first, `First ${tag}`, second, `Second ${tag}`])

    // Clicked, then signed up, set up and paid.
    await message(first, mail('asha'), 5, { clicked: 4.9 })
    await message(second, mail('asha'), 4.5)
    const asha = await owner('asha', 4)
    await cp.query(`INSERT INTO onboarding_drafts (owner_id, created_at) VALUES ($1, $2)`, [asha, ago(4)])
    await shop(asha, 'yearly', 300_000, [1])
    // There before, got a message, came back without a click.
    const ravi = await owner('ravi', 60)
    await visit(ravi, 20)
    await message(second, mail('ravi'), 3)
    await visit(ravi, 2)
    // Signed up too late, and a payment that only renews.
    await message(first, mail('late'), 25, { clicked: 25 })
    await owner('late', 5)
    const renews = await owner('renews', 90)
    await message(second, mail('renews'), 5)
    await shop(renews, 'monthly', 250_000, [33, 3])
    // Another address, but through the second step's link.
    const other = await owner('other', 1)
    await cp.query(`INSERT INTO owner_attribution (owner_id, utm, first_seen_at) VALUES ($1, $2::jsonb, $3)`, [other, JSON.stringify({ utm_source: 'jeffi_campaign', utm_campaign: 'x', utm_content: `${first.slice(0, 8)}.2` }), ago(1.1)])
    // A link from before the marks: by the campaign's name.
    const named = await owner('named', 1)
    await cp.query(`INSERT INTO owner_attribution (owner_id, utm, first_seen_at) VALUES ($1, $2::jsonb, $3)`, [named, JSON.stringify({ utm_source: 'jeffi_campaign', utm_campaign: `second-${tag}`, utm_content: `odd.value` }), ago(1.1)])
    // The first campaign's second step carries a coupon: one owner clicked, took and used it, one only took it, one took it unasked.
    await cp.query(`INSERT INTO platform_coupons (id, code, name, benefits) VALUES ($1, $2, 'Test', '[{"kind":"design","design":"ai","percentOff":100}]'::jsonb)`, [coupon, `T-${tag.toUpperCase()}`])
    await cp.query(`UPDATE ecom_campaigns SET steps = $2::jsonb WHERE id = $1`, [first, JSON.stringify([{ id: 'a' }, { id: 'b', coupon }])])
    const takes = async (who: string, use?: 'used' | 'held') => {
      const k = await cp.query(`INSERT INTO platform_coupon_claims (coupon_id, owner_id, source, claimed_at) VALUES ($1, $2, 'link', $3) RETURNING id`, [coupon, await owner(who, 90), ago(1)])
      if (use) await cp.query(`INSERT INTO platform_coupon_uses (claim_id, benefit, kind, terms, state) VALUES ($1, 0, 'design', '{}'::jsonb, $2)`, [k.rows[0].id, use])
    }
    await message(first, mail('dev'), 3, { step: 1, clicked: 2 })
    await message(second, mail('dev'), 2, { clicked: 1.5 })
    await takes('dev', 'used')
    await message(first, mail('mina'), 3, { step: 1 })
    await takes('mina', 'held')
    await message(first, mail('solo'), 3)
    await takes('solo', 'used')
    // A test send, a mail that came back and one of ours.
    await message(first, mail('tested'), 3, { test: true })
    await owner('tested', 1)
    await message(first, mail('bounced'), 3, { bounced: true })
    await owner('bounced', 1)
    await message(first, mail('team'), 3)
    await owner('team', 1)
    await cp.query(`INSERT INTO controller_users (email, role, status) VALUES ($1, 'support', 'active')`, [mail('team')])
  })

  afterAll(async () => {
    if (!cp) return
    await cp.query(`DELETE FROM ecom_campaigns WHERE id = ANY($1::uuid[])`, [[first, second]])
    await cp.query(`DELETE FROM billing_charges WHERE tenant_id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM billing_subscriptions WHERE tenant_id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM owner_tenants WHERE tenant_id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [tenants])
    await cp.query(`DELETE FROM auth_sessions WHERE principal_id = ANY($1::uuid[])`, [owners])
    await cp.query(`DELETE FROM owner_attribution WHERE owner_id = ANY($1::uuid[])`, [owners])
    await cp.query(`DELETE FROM onboarding_drafts WHERE owner_id = ANY($1::uuid[])`, [owners])
    await cp.query(`DELETE FROM platform_coupon_claims WHERE coupon_id = $1`, [coupon])
    await cp.query(`DELETE FROM platform_coupons WHERE id = $1`, [coupon])
    await cp.query(`DELETE FROM owners WHERE id = ANY($1::uuid[])`, [owners])
    await cp.query(`DELETE FROM controller_users WHERE email = $1`, [mail('team')])
    await endPool()
  })

  it('counts each for the message they clicked, or else for the last one they got', async () => {
    const rows = await outcomes.readOutcomes()
    expect(outcomes.broughtBy(rows, first)).toEqual({
      signed_up: { click: 2, sent: 0 }, started: { click: 1, sent: 0 }, paid: { click: 1, sent: 0 }, back: { click: 0, sent: 0 }, took: { click: 1, sent: 1 }, used: { click: 1, sent: 0 }, monthly: { click: 2500, sent: 0 },
    })
    expect(outcomes.broughtBy(rows, second)).toEqual({
      signed_up: { click: 1, sent: 0 }, started: { click: 0, sent: 0 }, paid: { click: 0, sent: 0 }, back: { click: 0, sent: 1 }, took: { click: 0, sent: 0 }, used: { click: 0, sent: 0 }, monthly: { click: 0, sent: 0 },
    })
    expect(rows!.filter(r => r.campaign_id === first && r.what === 'signed_up').map(r => r.step).sort()).toEqual([0, 1])
  })

  it('shows it in the list, the insights and by step', async () => {
    const { listCampaigns } = await import('@controller/lib/ecom-campaigns/campaigns')
    const { campaignInsights } = await import('@controller/lib/ecom-campaigns/insights')
    const list = await listCampaigns()
    expect(list.campaigns.find(c => c.id === first)?.brought?.paid).toEqual({ click: 1, sent: 0 })
    const i = await campaignInsights(first)
    expect(i.brought?.signed_up.click).toBe(2)
    expect(i.broughtBySteps.map(s => [s.step, s.brought.signed_up.click])).toEqual([[0, 1], [1, 1]])
  })
})
