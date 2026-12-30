// @vitest-environment node
//
// DB-backed (jeffi_test): Conversations > WhatsApp > Disconnect on the store's linked Meta number. The sender lookup
// runs its real SQL here; a mocked pool can't see Postgres reject a query (the 15 Dec lookup typed $3 two ways, so
// every lookup came back empty and Disconnect said no number was connected while the page showed one).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const graph = vi.hoisted(() => ({
  unsubscribeApp: vi.fn<(...a: any[]) => Promise<void>>(async () => {}),
  metaWhatsAppEnv: vi.fn(async () => ({ appId: 'app', appSecret: 's', configId: 'cfg', verifyToken: 'v', graphVersion: 'v21.0', configured: true, missing: [] as string[] })),
}))
vi.mock('@/lib/messaging/meta-graph', async orig => ({ ...(await orig<any>()), ...graph }))

const FLAGSHIP = '00000000-0000-0000-0000-000000000000'

describe.skipIf(!API_DB_ENABLED)('admin WhatsApp disconnect (real DB)', () => {
  let cp: any
  let db: typeof import('@/lib/shared/db')
  let senders: typeof import('@/lib/messaging/tenant-senders')
  let boot: typeof import('@admin/app/api/(admin)/admin/whatsapp/route')
  let link: typeof import('@admin/app/api/(admin)/admin/whatsapp/connect/route')
  let ownerSid = ''
  let staffSid = ''
  const tag = crypto.randomBytes(3).toString('hex')
  const number = `+1555${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
  const wabaId = `9${Date.now()}`

  const inboxRow = () => cp.query(`SELECT provider, status FROM tenant_messaging_senders WHERE tenant_id = $1::uuid AND channel = 'whatsapp' AND audience = 'inbox'`, [FLAGSHIP]).then((r: any) => r.rows)

  beforeAll(async () => {
    const url = requireTestDb()
    process.env.CONTROL_PLANE_DATABASE_URL = url
    process.env.SOCIAL_TOKEN_ENC_KEY ||= crypto.randomBytes(32).toString('hex')
    db = await import('@/lib/shared/db')
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    senders = await import('@/lib/messaging/tenant-senders')
    boot = await import('@admin/app/api/(admin)/admin/whatsapp/route')
    link = await import('@admin/app/api/(admin)/admin/whatsapp/connect/route')
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid: ownerSid } = await makeAdminSession(auth, FIXTURES.adminId, ['whatsapp:read', 'whatsapp:write'], 'super_admin'))
    ;({ sid: staffSid } = await makeAdminSession(auth, FIXTURES.adminId, ['whatsapp:read', 'whatsapp:write'], 'admin'))
    await cp.query(`DELETE FROM tenant_messaging_senders WHERE tenant_id = $1::uuid AND channel = 'whatsapp' AND audience = 'inbox'`, [FLAGSHIP])
    // What Embedded Signup saves (connectWhatsApp), without the Meta round trips.
    await senders.saveTenantSender({
      tenantId: FLAGSHIP, channel: 'whatsapp', audience: 'inbox', provider: 'meta', sender: number,
      config: { access_token: `tok-${tag}`, phone_number_id: `8${Date.now()}`, waba_id: wabaId, mode: 'coexistence' },
      extraMeta: { waba_id: wabaId, connected_at: new Date().toISOString() },
    })
  }, 120_000)

  afterAll(async () => {
    await cp?.query(`DELETE FROM tenant_messaging_senders WHERE tenant_id = $1::uuid AND channel = 'whatsapp' AND audience = 'inbox'`, [FLAGSHIP]).catch(() => {})
    await db?.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('the page shows the linked number and the sender lookup finds it', async () => {
    const res = await boot.GET(await apiRequest('GET', 'http://localhost/api/admin/whatsapp', { sid: ownerSid }) as any)
    expect(res.status).toBe(200)
    expect((await res.json()).connection.connected).toMatchObject({ number })
    expect(await senders.getTenantSender(FLAGSHIP, 'whatsapp', 'inbox')).toMatchObject({ provider: 'meta', sender: number })
  })

  it('only the owner may disconnect', async () => {
    const res = await link.DELETE(await apiRequest('DELETE', 'http://localhost/api/admin/whatsapp/connect', { sid: staffSid }) as any)
    expect(res.status).toBe(403)
    expect(await inboxRow()).toHaveLength(1)
  })

  it('Disconnect removes the number and the page then shows it disconnected', async () => {
    const res = await link.DELETE(await apiRequest('DELETE', 'http://localhost/api/admin/whatsapp/connect', { sid: ownerSid }) as any)
    expect(res.status).toBe(200)
    expect((await res.json()).connection.connected).toBeNull()
    expect(graph.unsubscribeApp).toHaveBeenCalledWith(wabaId, `tok-${tag}`)
    expect(await inboxRow()).toHaveLength(0)
    const page = await boot.GET(await apiRequest('GET', 'http://localhost/api/admin/whatsapp', { sid: ownerSid }) as any)
    expect((await page.json()).connection.connected).toBeNull()
  })

  it('a second Disconnect says nothing is connected', async () => {
    const res = await link.DELETE(await apiRequest('DELETE', 'http://localhost/api/admin/whatsapp/connect', { sid: ownerSid }) as any)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('No WhatsApp number is connected.')
  })
})
