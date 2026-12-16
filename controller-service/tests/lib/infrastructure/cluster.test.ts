import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/provisioning/tiers', () => ({ POOL_NODE_CAPACITY: 3 }))

const clusterConnection = vi.hoisted(() => vi.fn())
const request = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/infrastructure/kubeconfig', () => ({ clusterConnection: (...a: unknown[]) => clusterConnection(...a) }))
vi.mock('node:https', () => ({ default: { request }, request }))

import { cpuCores, memBytes, nodeCloud, nodeRole, summarize, getCluster, resetClusterCache } from '@controller/lib/infrastructure/cluster'

describe('cpuCores', () => {
  it.each([
    ['250m', 0.25],
    ['2', 2],
    ['1500000n', 0.0015],
    ['', 0],
    [null, 0],
    [undefined, 0],
    [4, 4],
    ['junk', 0],
  ])('%s -> %s', (q, n) => expect(cpuCores(q as any)).toBeCloseTo(n as number, 9))
})

describe('memBytes', () => {
  it.each([
    ['16Gi', 16 * 1024 ** 3],
    ['512Mi', 512 * 1024 ** 2],
    ['1000k', 1_000_000],
    ['2048', 2048],
    ['', 0],
    [null, 0],
    ['nope', 0],
  ])('%s -> %s', (q, n) => expect(memBytes(q as any)).toBe(n))
})

const node = (labels: Record<string, string> = {}, providerID?: string) => ({ metadata: { labels }, spec: { providerID } })

describe('nodeCloud / nodeRole', () => {
  it('prefers the jeffi.io/cloud label, then the provider id, then the role', () => {
    expect(nodeCloud(node({ 'jeffi.io/cloud': 'azure' }, 'aws://x'))).toBe('azure')
    expect(nodeCloud(node({}, 'aws://eu/i-1'))).toBe('aws')
    expect(nodeCloud(node({}, 'azure:///sub/vm'))).toBe('azure')
    for (const role of ['dedicated', 'pool-basic', 'edge']) expect(nodeCloud(node({ 'jeffi.io/role': role }))).toBe('aws')
    expect(nodeCloud(node({ 'jeffi.io/role': 'core' }))).toBe('unknown')
    expect(nodeCloud(node({ 'jeffi.io/cloud': 'gcp' }))).toBe('unknown')
    expect(nodeCloud(null)).toBe('unknown')
  })

  it('reads the role label, falls back to control-plane, then worker', () => {
    expect(nodeRole(node({ 'jeffi.io/role': 'edge' }))).toBe('edge')
    expect(nodeRole(node({ 'node-role.kubernetes.io/control-plane': 'true' }))).toBe('control-plane')
    expect(nodeRole(node({ 'node-role.kubernetes.io/master': '' }))).toBe('control-plane')
    expect(nodeRole(node())).toBe('worker')
  })
})

const cond = (ready: boolean) => [{ type: 'Ready', status: ready ? 'True' : 'False' }]
const NODES = [
  {
    metadata: { name: 'core-1', labels: { 'jeffi.io/role': 'core', 'jeffi.io/cloud': 'azure', 'topology.kubernetes.io/region': 'centralindia' }, creationTimestamp: '2026-01-01T00:00:00Z' },
    spec: {},
    status: { conditions: cond(true), capacity: { cpu: '4', memory: '16Gi', pods: '110' }, allocatable: { cpu: '3800m', memory: '15Gi', pods: '100' }, nodeInfo: { kubeletVersion: 'v1.31.0' } },
  },
  {
    metadata: { name: 'edge-1', labels: { 'jeffi.io/role': 'edge', 'node.kubernetes.io/instance-type': 't4g.small', 'topology.kubernetes.io/region': 'us-east-1', 'topology.kubernetes.io/zone': 'us-east-1a' } },
    spec: { providerID: 'aws://us-east-1a/i-1' },
    status: { conditions: cond(true), capacity: { cpu: '2', memory: '4Gi', pods: '110' } },
  },
  {
    metadata: { name: 't-acme', labels: { 'jeffi.io/role': 'dedicated', 'jeffi.io/tenant': 'acme', 'jeffi.io/cloud': 'aws' } },
    spec: { unschedulable: true },
    status: { conditions: cond(false), capacity: { cpu: '2', memory: '8Gi', pods: '50' } },
  },
]
const pod = (o: { name: string; ns: string; slug?: string; node?: string; phase?: string; ready?: boolean; deleting?: boolean; containers?: any[]; init?: any[] }) => ({
  metadata: { name: o.name, namespace: o.ns, labels: o.slug ? { 'jeffi.io/tenant': o.slug } : {}, ...(o.deleting ? { deletionTimestamp: '2026-11-29T00:00:00Z' } : {}) },
  spec: { nodeName: o.node, containers: o.containers ?? [], initContainers: o.init ?? [] },
  status: { phase: o.phase ?? 'Running', conditions: cond(o.ready ?? true) },
})
const req = (cpu?: string, memory?: string) => ({ resources: { requests: { cpu, memory } } })
const PODS = [
  pod({ name: 'a1', ns: 'tenant-acme', slug: 'acme', node: 't-acme', containers: [req('250m', '256Mi'), req('250m', '256Mi')], init: [req('1', '128Mi')] }),
  pod({ name: 'a2', ns: 'tenant-acme', slug: 'acme', node: 't-acme', phase: 'Pending', ready: false, containers: [req('100m')] }),
  pod({ name: 'a3', ns: 'tenant-acme', slug: 'acme', node: 't-acme', phase: 'Succeeded', containers: [req('4')] }),
  pod({ name: 'a4', ns: 'tenant-acme', slug: 'acme', node: 't-acme', deleting: true, containers: [req('4')] }),
  pod({ name: 'k1', ns: 'kube-system', node: 'core-1', containers: [req('100m', '64Mi')] }),
  pod({ name: 'b1', ns: 'tenant-beta', slug: 'beta', node: 'edge-1', containers: [req('50m')] }),
]
const NS = [
  { metadata: { name: 'tenant-acme', labels: { 'jeffi.io/tenant': 'acme', 'jeffi.io/placement': 'dedicated', 'jeffi.io/plan': 'basic' } } },
  { metadata: { name: 'tenant-beta', labels: { 'jeffi.io/tenant': 'beta', 'jeffi.io/placement': 'pool' } } },
  { metadata: { name: 'tenant-old', labels: { 'jeffi.io/plan': 'basic' } } },
  { metadata: { name: 'tenant-pro', labels: { 'jeffi.io/plan': 'pro' } } },
]
const CONN = { name: 'jeffi', mode: 'in-cluster' as const, server: 'https://10.0.0.1:443' }
const AT = new Date('2026-11-29T00:00:00Z')

describe('summarize', () => {
  const metrics = [{ metadata: { name: 'core-1' }, usage: { cpu: '500m', memory: '2Gi' } }]
  const snap = summarize({ nodes: NODES, pods: PODS, namespaces: NS, metrics, version: 'v1.31.0+k3s1' }, CONN, AT)

  it('describes the connection and sorts nodes by cloud, role, name', () => {
    expect(snap).toMatchObject({ connected: true, name: 'jeffi', mode: 'in-cluster', server: CONN.server, version: 'v1.31.0+k3s1', at: AT.toISOString(), metrics: true })
    expect(snap.nodes.map(n => n.name)).toEqual(['edge-1', 't-acme', 'core-1'])
  })

  it('reads node identity, readiness and capacity', () => {
    const [edge, acme, core] = snap.nodes
    expect(edge).toMatchObject({ cloud: 'aws', role: 'edge', instanceType: 't4g.small', region: 'us-east-1', zone: 'us-east-1a', ready: true, poolCapacity: null })
    expect(acme).toMatchObject({ cloud: 'aws', role: 'dedicated', tenant: 'acme', ready: false, unschedulable: true })
    expect(core).toMatchObject({ cloud: 'azure', role: 'core', kubelet: 'v1.31.0', createdAt: '2026-01-01T00:00:00Z' })
    expect(core.cpu).toMatchObject({ capacity: 4, allocatable: 3.8 })
    expect(core.memory.allocatable).toBe(15 * 1024 ** 3)
    expect(core.pods).toEqual({ running: 1, capacity: 100 })
    expect(edge.cpu.allocatable).toBe(2)
  })

  it('counts live pods only, with init containers reserving the larger request', () => {
    const acme = snap.nodes.find(n => n.name === 't-acme')!
    expect(acme.pods.running).toBe(2)
    expect(acme.cpu.requested).toBeCloseTo(1.1, 9)
    expect(acme.memory.requested).toBe(512 * 1024 ** 2)
  })

  it('maps usage from metrics, null where a node has none', () => {
    const core = snap.nodes.find(n => n.name === 'core-1')!
    expect(core.cpu.used).toBe(0.5)
    expect(core.memory.used).toBe(2 * 1024 ** 3)
    expect(snap.nodes.find(n => n.name === 'edge-1')!.cpu.used).toBeNull()
  })

  it('groups tenant-namespace pods per store and ignores finished or terminating ones', () => {
    expect(snap.storePods).toEqual({ acme: { ready: 1, total: 2 }, beta: { ready: 1, total: 1 } })
    expect(snap.storeNodes).toEqual({ acme: ['t-acme'], beta: ['edge-1'] })
  })

  it('files the platform namespace pods under the flagship slug', () => {
    const pods = [pod({ name: 'c1', ns: 'jeffi', node: 'core-1' }), pod({ name: 'c2', ns: 'jeffi', node: 'core-1', ready: false })]
    const s = summarize({ nodes: NODES, pods, namespaces: [], metrics: null, version: null }, CONN, AT)
    expect(s.storePods).toEqual({ platform: { ready: 1, total: 2 } })
    expect(s.storeNodes).toEqual({ platform: ['core-1'] })
    expect(s.nodes.filter(n => n.flagship).map(n => n.name)).toEqual(['core-1'])
  })

  it('finds pool stores by placement label, else the old basic plan label', () => {
    expect(snap.poolStores).toEqual(['beta', 'old'])
  })

  it('reports no usage without metrics', () => {
    const s = summarize({ nodes: NODES, pods: [], namespaces: [], metrics: null, version: null }, CONN, AT)
    expect(s.metrics).toBe(false)
    expect(s.nodes.every(n => n.cpu.used === null && n.memory.used === null)).toBe(true)
    expect(s.version).toBeNull()
  })

  it('caps a pool node capacity label at POOL_NODE_CAPACITY and defaults to it', () => {
    const pool = (labels: Record<string, string>) => ({ metadata: { name: 'p', labels: { 'jeffi.io/pool': 'basic', ...labels } }, status: { capacity: { cpu: '2' } } })
    const cap = (labels: Record<string, string>) => summarize({ nodes: [pool(labels)], pods: [], namespaces: [], metrics: null, version: null }, CONN, AT).nodes[0].poolCapacity
    expect(cap({ 'jeffi.io/pool-capacity': '10' })).toBe(3)
    expect(cap({ 'jeffi.io/pool-capacity': '2' })).toBe(2)
    expect(cap({ 'jeffi.io/pool-capacity': '0' })).toBe(0)
    expect(cap({})).toBe(3)
    expect(cap({ 'jeffi.io/pool-capacity': 'x' })).toBe(3)
  })
})

function serve(route: (path: string) => { status: number; body?: unknown } | Error) {
  request.mockImplementation((opts: any, cb: (res: any) => void) => {
    const r = new EventEmitter() as any
    r.destroy = vi.fn()
    r.end = () =>
      setTimeout(() => {
        const out = route(opts.path)
        if (out instanceof Error) return r.emit('error', out)
        const res = new EventEmitter() as any
        res.statusCode = out.status
        cb(res)
        res.emit('data', out.body === undefined ? '' : JSON.stringify(out.body))
        res.emit('end')
      }, 0)
    return r
  })
}

const LIVE = { ok: true, conn: { mode: 'in-cluster', name: 'jeffi', server: 'https://10.0.0.1:443', token: 'tok' } }

describe('getCluster', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetClusterCache()
    delete process.env.INFRA_KUBECONFIG
  })

  it('is not connected when there is no connection, with the reason', async () => {
    clusterConnection.mockResolvedValue({ ok: false, reason: 'INFRA_KUBECONFIG is not set', kubeconfig: null })
    expect(await getCluster()).toEqual({ connected: false, reason: 'INFRA_KUBECONFIG is not set', kubeconfig: null })
    expect(request).not.toHaveBeenCalled()
  })

  it('reads nodes, pods, namespaces and version; metrics 404 means metrics:false', async () => {
    clusterConnection.mockResolvedValue(LIVE)
    serve(path => {
      if (path === '/api/v1/nodes') return { status: 200, body: { items: NODES } }
      if (path === '/api/v1/pods') return { status: 200, body: { items: PODS } }
      if (path.startsWith('/api/v1/namespaces')) return { status: 200, body: { items: NS } }
      if (path.startsWith('/apis/metrics.k8s.io')) return { status: 404, body: {} }
      if (path === '/version') return { status: 200, body: { gitVersion: 'v1.31.0+k3s1' } }
      return { status: 500 }
    })
    const s = await getCluster()
    expect(s).toMatchObject({ connected: true, version: 'v1.31.0+k3s1', metrics: false, poolStores: ['beta', 'old'] })
    if (s.connected) expect(s.nodes).toHaveLength(3)
    const nsCall = request.mock.calls.find(c => c[0].path.startsWith('/api/v1/namespaces'))![0]
    expect(decodeURIComponent(nsCall.path)).toContain('labelSelector=jeffi.io/tier=tenant')
    expect(nsCall.headers.Authorization).toBe('Bearer tok')
    expect(nsCall.method).toBe('GET')
  })

  it('reports an unreachable cluster as not connected', async () => {
    clusterConnection.mockResolvedValue(LIVE)
    serve(() => new Error('ECONNREFUSED'))
    const s = await getCluster()
    expect(s.connected).toBe(false)
    if (!s.connected) {
      expect(s.reason).toMatch(/https:\/\/10\.0\.0\.1:443 unreachable: ECONNREFUSED/)
      expect(s.kubeconfig).toBeNull()
    }
  })

  it('names the kubeconfig file when a kubeconfig connection fails', async () => {
    process.env.INFRA_KUBECONFIG = '/etc/kube.yaml'
    clusterConnection.mockResolvedValue({ ok: true, conn: { ...LIVE.conn, mode: 'kubeconfig' } })
    serve(() => new Error('boom'))
    const s = await getCluster()
    if (!s.connected) expect(s.kubeconfig).toBe('/etc/kube.yaml')
  })

  it('caches within the TTL and re-reads when fresh is asked for', async () => {
    clusterConnection.mockResolvedValue(LIVE)
    serve(path => ({ status: 200, body: path === '/version' ? { gitVersion: 'v1' } : { items: [] } }))
    const a = await getCluster()
    const calls = request.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    expect(await getCluster()).toBe(a)
    expect(request.mock.calls.length).toBe(calls)
    await getCluster({ fresh: true })
    expect(request.mock.calls.length).toBe(calls * 2)
  })
})
