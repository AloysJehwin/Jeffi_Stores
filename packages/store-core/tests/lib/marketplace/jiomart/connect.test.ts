import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ resolve: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/shared/db', async importOriginal => ({ ...(await importOriginal<object>()), queryOne: vi.fn(async () => ({ id: '1', at: null })), queryMany: vi.fn(async () => []), query: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<object>()), resolveTenant: async () => ({ tenantId: 't1', slug: 'acme' }) }))
vi.mock('@/lib/integrations/resolve', async importOriginal => ({ ...(await importOriginal<object>()), resolveMarketplaceCreds: m.resolve, saveMarketplaceCreds: m.save }))

import { connectionPost, marketplaceConnectionStatus } from '@/lib/marketplace/connection-route'
import { clearTokenCache } from '@/lib/marketplace/http'
import { fakeKonnect } from './fake-konnect'

// Connecting JioMart through Fynd Konnect: live needs the address Fynd gives the store, test has its own.
const ASK = 'Ask Fynd for your Konnect address and type it here.'
const fields = { connect_via: 'konnect', konnect_username: 'store-user', konnect_password: 'store-pass', warehouse_ids: 'LOC-1' }
const admin = { adminId: 'a1', email: 'owner@example.com', role: 'staff', scopes: ['jiomart:write'] } as any
const post = async (qs: string, mode: string, over: Record<string, string> = {}) => {
  const body = JSON.stringify({ mode, fields: { ...fields, ...over } })
  const res = await connectionPost(new NextRequest(`https://acme.example.com/api/admin/marketplaces/jiomart/connection${qs}`, { method: 'POST', body, headers: { 'content-type': 'application/json' } }), 'jiomart', admin)
  return { status: res.status, body: await res.json() }
}

let api: ReturnType<typeof fakeKonnect>
beforeEach(() => {
  vi.clearAllMocks()
  clearTokenCache()
  m.resolve.mockResolvedValue(null)
  api = fakeKonnect()
})
afterEach(() => vi.unstubAllGlobals())

describe('connecting JioMart through Fynd Konnect', () => {
  it('asks for the address in live, on Test and on Connect', async () => {
    for (const qs of ['?action=test', '']) expect(await post(qs, 'live')).toEqual({ status: 400, body: { error: ASK, problems: [ASK] } })
    expect(await post('', 'live', { warehouse_ids: '' })).toMatchObject({ status: 400, body: { problems: ['Enter Selling location IDs.', ASK] } })
    expect(m.save).not.toHaveBeenCalled()
    expect(api.calls).toHaveLength(0)
  })

  it('connects with the address, and in the sandbox or with files without one', async () => {
    expect((await post('', 'live', { konnect_host: 'https://konnect.example.com' })).status).toBe(200)
    expect((await post('?action=test', 'sandbox')).body.ok).toBe(true)
    expect((await post('', 'live', { connect_via: 'files' })).status).toBe(200)
    expect(m.save).toHaveBeenCalledTimes(2)
  })

  it('tells the form about it', async () => {
    m.resolve.mockResolvedValue({ mode: 'live', fields })
    const s = await marketplaceConnectionStatus('jiomart')
    expect(s.fields.filter(f => f.askWhenLive).map(f => [f.key, f.set, f.askWhenLive])).toEqual([['konnect_host', false, ASK]])
  })
})
