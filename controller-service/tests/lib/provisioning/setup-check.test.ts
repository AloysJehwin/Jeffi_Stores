import { beforeEach, describe, expect, it, vi } from 'vitest'

// What a new store's setup needs, asked for without building anything.

vi.mock('server-only', () => ({}))
const compute = vi.hoisted(() => ({ checkNodeLaunch: vi.fn(), releaseImages: vi.fn(), isReady: (n: any) => n.ready }))
vi.mock('@/lib/k8s/tenant-compute', () => compute)
const k8s = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/lib/k8s/client', () => k8s)
const dns = vi.hoisted(() => ({ resolve4: vi.fn() }))
vi.mock('node:dns/promises', () => ({ ...dns, default: dns }))
const rz = vi.hoisted(() => ({ payments: { all: vi.fn() }, transfers: { all: vi.fn() } }))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: async () => rz }))

const courier = vi.hoisted(() => ({ centralDelhivery: vi.fn(), verifyDelhiveryToken: vi.fn() }))
vi.mock('@/lib/integrations/central', () => ({ centralDelhivery: courier.centralDelhivery }))
vi.mock('@/lib/shipping/delhivery', () => ({ verifyDelhiveryToken: courier.verifyDelhiveryToken }))

import { assertServerLaunch } from '@controller/lib/provisioning/launch-check'
import { runSetupChecks, SETUP_CHECKS } from '@controller/lib/provisioning/setup-check'

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(process.env, { PROVISIONING_PROVIDER: 'aws', PROVISIONING_COMPUTE: 'k8s', CLUSTER_INGRESS_IP: '203.0.113.7' })
  compute.checkNodeLaunch.mockResolvedValue({ imageId: 'ami-1', securityGroupId: 'sg-1', iamProfile: 'p' })
  compute.releaseImages.mockResolvedValue(Object.fromEntries(['storefront', 'admin', 'business', 'messaging', 'documents'].map(k => [k, `r/${k}:abc`])))
  k8s.list.mockResolvedValue([{ metadata: { name: 'core' }, ready: true }])
  dns.resolve4.mockResolvedValue(['203.0.113.7'])
  rz.payments.all.mockResolvedValue({ items: [] })
  rz.transfers.all.mockResolvedValue({ items: [] })
  courier.centralDelhivery.mockResolvedValue({ token: 'made-up' })
  courier.verifyDelhiveryToken.mockResolvedValue('valid')
})

describe('runSetupChecks', () => {
  it('says yes to each part when all is in place', async () => {
    const r = await runSetupChecks()
    expect(r.map(c => c.id)).toEqual([...SETUP_CHECKS])
    expect(r.filter(c => !c.ok)).toEqual([])
    expect(r.find(c => c.id === 'server')!.detail).toBe('ami-1, sg-1, p')
  })

  it('names every obstacle, and one does not hide another', async () => {
    process.env.PROVISIONING_PROVIDER = 'stub'
    compute.checkNodeLaunch.mockRejectedValue(new Error('k8s node launch needs K8S_NODE_SECURITY_GROUP'))
    compute.releaseImages.mockResolvedValue({ storefront: 'r/s:abc' })
    k8s.list.mockResolvedValue([{ metadata: { name: 'core' }, ready: true }, { metadata: { name: 'tenant-edge' }, ready: false }])
    dns.resolve4.mockResolvedValue(['198.51.100.1'])
    rz.transfers.all.mockRejectedValue({ error: { description: 'Route is not enabled' } })
    const r = Object.fromEntries((await runSetupChecks()).map(c => [c.id, c]))
    expect(r.engine).toMatchObject({ ok: false, detail: expect.stringContaining('PROVISIONING_PROVIDER=stub') })
    expect(r.cluster).toMatchObject({ ok: false, detail: 'not ready: tenant-edge' })
    expect(r.server).toMatchObject({ ok: false, detail: expect.stringContaining('K8S_NODE_SECURITY_GROUP') })
    expect(r.images).toMatchObject({ ok: false, detail: 'no released image for admin, business, messaging, documents' })
    expect(r.dns).toMatchObject({ ok: false, detail: expect.stringContaining('198.51.100.1: none of our servers (203.0.113.7)') })
    expect(r.payments.ok).toBe(true)
    expect(r.payouts).toMatchObject({ ok: false, detail: 'Route is not enabled' })
    expect(r.courier.ok).toBe(true)
  })

  it('takes the store addresses pointing at any of our servers', async () => {
    k8s.list.mockResolvedValue([{ metadata: { name: 'core' }, ready: true, status: { addresses: [{ type: 'InternalIP', address: '100.64.0.1' }, { type: 'ExternalIP', address: '198.51.100.9' }] } }])
    dns.resolve4.mockResolvedValue(['198.51.100.9'])
    expect((await runSetupChecks()).find(c => c.id === 'dns')).toMatchObject({ ok: true, detail: expect.stringMatching(/→ 198\.51\.100\.9 \(core\)$/) })
  })

  it.each([
    [null, 'valid', /DELHIVERY_API_KEY is not set/],
    [{ token: 'made-up' }, 'invalid', /refused our key/],
    [{ token: 'made-up' }, 'unverified', /did not answer/],
  ])('says why the courier account is not ready (%o, %s)', async (account, answer, why) => {
    courier.centralDelhivery.mockResolvedValue(account)
    courier.verifyDelhiveryToken.mockResolvedValue(answer)
    expect((await runSetupChecks()).find(c => c.id === 'courier')).toMatchObject({ ok: false, detail: expect.stringMatching(why) })
  })
})

describe('assertServerLaunch', () => {
  it('stops the setup on a lasting refusal, and lets a passing fault be tried again', async () => {
    await expect(assertServerLaunch('t4g.small')).resolves.toBeUndefined()
    compute.checkNodeLaunch.mockRejectedValue(new Error('RunInstances failed (403): UnauthorizedOperation'))
    await expect(assertServerLaunch('t4g.small')).rejects.toThrow(/^preflight: the store's server can't be launched: .*UnauthorizedOperation/)
    compute.checkNodeLaunch.mockRejectedValue(new Error('RunInstances failed (503): RequestLimitExceeded'))
    await expect(assertServerLaunch('t4g.small')).rejects.toThrow(/^RunInstances failed \(503\)/)
  })
})
