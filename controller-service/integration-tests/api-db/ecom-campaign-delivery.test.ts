// @vitest-environment node
//
// DB-backed (jeffi_test): what became of a campaign's WhatsApp and SMS, taken over from messaging-service's events.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('delivered and read of campaign messages (real DB)', () => {
  let cp: any
  let campaignId: string
  const tag = crypto.randomBytes(3).toString('hex')
  const ref = (who: string) => `apitest-${tag}-${who}`

  /** A sent campaign message with the events messaging-service noted for it. */
  const message = async (who: string, channel: 'whatsapp' | 'sms' | 'email', events: string[], o: { status?: string; error?: string; daysAgo?: number } = {}) => {
    await cp.query(
      `INSERT INTO ecom_campaign_recipients (campaign_id, channel, destination, status, provider_ref, token, sent_at) VALUES ($1, $2, $3, 'sent', $4, $5, now() - make_interval(days => $6::int))`,
      [campaignId, channel, who, ref(who), crypto.randomBytes(12).toString('hex'), o.daysAgo ?? 0]
    )
    const m = await cp.query(
      `INSERT INTO messages (tenant_id, channel, to_address, body, status, provider_ref, error) VALUES ('00000000-0000-0000-0000-000000000000', $1, $2, 'x', $3, $4, $5) RETURNING id`,
      [channel, who, o.status ?? 'sent', ref(who), o.error ?? null]
    )
    for (const [i, e] of events.entries())
      await cp.query(`INSERT INTO message_events (message_id, event, occurred_at) VALUES ($1, $2, now() + make_interval(secs => $3::int))`, [m.rows[0].id, e, i])
  }

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    campaignId = (await cp.query(`INSERT INTO ecom_campaigns (name, status) VALUES ($1, 'running') RETURNING id`, [`Delivery ${tag}`])).rows[0].id
  })
  afterAll(async () => {
    if (!cp) return
    await cp.query(`DELETE FROM ecom_campaigns WHERE id = $1`, [campaignId])
    await cp.query(`DELETE FROM messages WHERE provider_ref LIKE $1`, [`apitest-${tag}-%`])
    await endPool()
  })

  it('marks what arrived, what was read and what never came through', async () => {
    const { syncDelivery } = await import('@controller/lib/ecom-campaigns/delivery')
    const { campaignInsights, listRecipients } = await import('@controller/lib/ecom-campaigns/insights')
    await message('read', 'whatsapp', ['sent', 'delivered', 'read'], { status: 'delivered' })
    await message('arrived', 'whatsapp', ['sent', 'delivered'], { status: 'delivered' })
    await message('sms', 'sms', ['delivered'], { status: 'delivered' })
    await message('onitsway', 'whatsapp', ['sent'])
    await message('capped', 'whatsapp', ['failed'], { status: 'failed', error: 'Meta held it back' })
    await message('old', 'whatsapp', ['delivered'], { status: 'delivered', daysAgo: 9 })
    await message('mail', 'email', ['delivered'], { status: 'delivered' })
    expect(await syncDelivery()).toBe(4)
    expect(await syncDelivery()).toBe(0)
    const { rows } = await listRecipients(campaignId, { limit: 20, offset: 0 })
    expect(Object.fromEntries(rows.map(r => [r.destination, [r.status, !!r.delivered_at, !!r.opened_at, r.reason]]))).toEqual({
      read: ['sent', true, true, null], arrived: ['sent', true, false, null], sms: ['sent', true, false, null], onitsway: ['sent', false, false, null],
      capped: ['failed', false, false, 'Meta held it back'], old: ['sent', false, false, null], mail: ['sent', false, false, null],
    })
    expect((await campaignInsights(campaignId)).totals).toMatchObject({ sent: 6, failed: 1, messages: 5, delivered: 3, opened: 1 })
    expect((await listRecipients(campaignId, { status: 'delivered', limit: 20, offset: 0 })).total).toBe(3)

    // A read that comes later is still taken over.
    await cp.query(`INSERT INTO message_events (message_id, event) SELECT id, 'read' FROM messages WHERE provider_ref = $1`, [ref('arrived')])
    expect(await syncDelivery()).toBe(1)
    expect((await campaignInsights(campaignId)).byChannel.find(c => c.channel === 'whatsapp')).toMatchObject({ messages: 4, delivered: 2, opened: 2 })
  })

  it('goes by the message it looked up, not by its reference', async () => {
    const { syncDelivery } = await import('@controller/lib/ecom-campaigns/delivery')
    await message('again', 'whatsapp', ['delivered'], { status: 'delivered' })
    await cp.query(
      `INSERT INTO ecom_campaign_recipients (campaign_id, channel, destination, status, provider_ref, token, sent_at) VALUES ($1, 'whatsapp', 'before', 'sent', $2, $3, now() - interval '9 days')`,
      [campaignId, ref('again'), crypto.randomBytes(12).toString('hex')]
    )
    expect(await syncDelivery()).toBe(1)
    expect((await cp.query(`SELECT delivered_at FROM ecom_campaign_recipients WHERE campaign_id = $1 AND destination = 'before'`, [campaignId])).rows[0].delivered_at).toBeNull()
  })
})
