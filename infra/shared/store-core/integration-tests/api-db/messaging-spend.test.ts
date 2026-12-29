// @vitest-environment node
//
// DB-backed (jeffi_test): Finance → Messaging names what was sent. April 2018, a month no other test sends in.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'
import { INDIA_REGION } from '@/lib/region/store-region'

const APRIL = { from: '2018-04-01', to: '2018-04-30' }

describe.skipIf(!API_DB_ENABLED)('messaging spend by template (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const to = `${uniqueSuffix()}@example.test`

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const mails: [string | null, string | null][] = [['return_status', 'order'], ['return_status', 'order'], [null, 'support'], ['', 'support'], ['messaging/custom', 'campaign'], [null, null]]
    for (const [template, kind] of mails)
      await db.query(`INSERT INTO email_logs (email, template_name, kind, status, sent_at) VALUES ($1, $2, $3, 'sent', '2018-04-10T10:00:00Z')`, [to, template, kind])
    await db.query(`INSERT INTO message_logs (channel, to_number, kind, status, price, sent_at) VALUES ('sms', '+490000000000', 'otp', 'sent', 1, '2018-04-10T10:00:00Z')`)
  })

  afterAll(async () => {
    await db.query(`DELETE FROM email_logs WHERE email = $1`, [to])
    await db.query(`DELETE FROM message_logs WHERE to_number = '+490000000000' AND sent_at < '2018-05-01'`)
    await endPool()
  })

  it('puts a mail without a template under what it was logged as', async () => {
    const { getMessagingOverview } = await import('@/lib/finance/messaging-spend')
    const rows = (await getMessagingOverview(APRIL)).by_template.map(r => [r.slug, r.channel, r.sends])
    expect(rows).toHaveLength(5)
    expect(rows).toEqual(expect.arrayContaining([['return_status', 'email', 2], ['support', 'email', 2], ['campaign', 'email', 1], ['', 'email', 1], ['otp', 'sms', 1]]))
  })

  it('writes names, not codes, into the export', async () => {
    const { MESSAGING_SPEND_EXPORT } = await import('@/lib/export/definitions/financial')
    const sections = await MESSAGING_SPEND_EXPORT.sections({ filters: { channels: ['sms', 'whatsapp', 'email'] }, range: APRIL, region: INDIA_REGION } as any)
    const names = (sections.find(s => s.key === 'templates')!.rows as { slug: string }[]).map(r => r.slug)
    expect(names.sort()).toEqual(['Campaign', 'Other', 'Return status', 'Sign-in code', 'Support'])
  })
})
