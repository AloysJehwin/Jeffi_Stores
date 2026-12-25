import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/provisioning/tiers', () => ({ POOL_NODE_CAPACITY: 3 }))
const k8s = vi.hoisted(() => ({ inCluster: vi.fn(() => true), list: vi.fn() }))
vi.mock('@/lib/k8s/client', () => k8s)
// No kubeconfig: the metrics call rejects, so loadFlagshipInfra runs without usage.
vi.mock('@controller/lib/infrastructure/kubeconfig', () => ({ clusterConnection: async () => ({ ok: false, reason: 'no cluster', kubeconfig: null }) }))

import { loadFlagshipInfra, resetFlagshipCache, summarizeFlagship } from '@controller/lib/infrastructure/flagship'
import { managedDbHost } from '@controller/lib/infrastructure/flagship-db'

const cond = (ok: boolean) => [{ type: 'Ready', status: ok ? 'True' : 'False' }]
const container = (image: string, cpu = '250m', memory = '256Mi') => ({ name: 'app', image, resources: { requests: { cpu, memory }, limits: { cpu: '1', memory: '1Gi' } } })
const deployment = (name: string, service: string, replicas: number, ready: number) => ({
  metadata: { name, labels: { 'jeffi.io/service': service } },
  spec: { replicas, template: { spec: { containers: [container(`reg.example/${name}:v1.2`)] } } },
  status: { readyReplicas: ready },
})
const pod = (name: string, owner: { kind: string; name: string }, node: string, ready = true) => ({
  metadata: { name, ownerReferences: [owner] },
  spec: { nodeName: node },
  status: { phase: 'Running', startTime: '2026-11-01T00:00:00Z', conditions: cond(ready), containerStatuses: [{ restartCount: 2 }] },
})
const postgres = {
  metadata: { name: 'flagship-postgres', labels: { 'jeffi.io/service': 'postgres' } },
  spec: { replicas: 1, template: { spec: { containers: [container('postgres:16')], volumes: [{ name: 'data', hostPath: { path: '/var/lib/jeffi-pg/data' } }] } } },
  status: { readyReplicas: 1 },
}
const node = (name: string, labels: Record<string, string>, cpu: string, memory: string, disk?: string) => ({
  metadata: { name, labels, creationTimestamp: '2026-01-01T00:00:00Z' },
  spec: {},
  status: { conditions: cond(true), capacity: { cpu, memory, 'ephemeral-storage': disk }, nodeInfo: { kubeletVersion: 'v1.31.0' } },
})

const RAW = {
  deployments: [deployment('jeffi-stores-admin-service', 'admin', 2, 2), deployment('jeffi-stores-voice-service', 'voice', 0, 0)],
  statefulSets: [postgres],
  pods: [
    pod('admin-abc-1', { kind: 'ReplicaSet', name: 'jeffi-stores-admin-service-7d9f' }, 'core'),
    pod('admin-abc-2', { kind: 'ReplicaSet', name: 'jeffi-stores-admin-service-7d9f' }, 'core', false),
    pod('flagship-postgres-0', { kind: 'StatefulSet', name: 'flagship-postgres' }, 'core'),
  ],
  pvcs: [{ metadata: { name: 'redis-data' }, spec: { storageClassName: 'local-path', resources: { requests: { storage: '1Gi' } } }, status: { phase: 'Bound', capacity: { storage: '1Gi' } } }],
  certs: [{ metadata: { name: 'wildcard-jeffistores', namespace: 'jeffi-edge' }, spec: { dnsNames: ['jeffistores.in', '*.jeffistores.in'] }, status: { conditions: cond(true), notAfter: '2027-02-01T00:00:00Z', renewalTime: '2027-01-01T00:00:00Z' } }],
  nodes: [
    node('core', { 'jeffi.io/role': 'core', 'jeffi.io/cloud': 'azure', 'kubernetes.io/arch': 'arm64', 'node.kubernetes.io/instance-type': 'k3s' }, '4', '32Gi', '132Gi'),
    node('tenant-edge', { 'jeffi.io/role': 'edge', 'jeffi.io/cloud': 'aws', 'node.kubernetes.io/instance-type': 't4g.small' }, '2', '2Gi'),
    node('t-acme', { 'jeffi.io/role': 'dedicated', 'jeffi.io/tenant': 'acme', 'jeffi.io/cloud': 'aws' }, '2', '8Gi'),
  ],
  podMetrics: [{ metadata: { name: 'admin-abc-1' }, containers: [{ usage: { cpu: '100m', memory: '200Mi' } }, { usage: { cpu: '50m', memory: '50Mi' } }] }],
  nodeMetrics: [{ metadata: { name: 'core' }, usage: { cpu: '500m', memory: '8Gi' } }],
}
const OPTS = { namespace: 'jeffi', edgeNamespace: 'jeffi-edge', vmSize: 'Standard_E4ps_v6' }

describe('summarizeFlagship', () => {
  const f = summarizeFlagship(RAW, OPTS, new Date('2026-12-02T00:00:00Z'))

  it('lists every Deployment and StatefulSet with replicas, resources, pods and usage', () => {
    expect(f.workloads.map(w => [w.name, w.kind, w.ready, w.desired])).toEqual([
      ['jeffi-stores-admin-service', 'Deployment', 2, 2],
      ['flagship-postgres', 'StatefulSet', 1, 1],
      ['jeffi-stores-voice-service', 'Deployment', 0, 0],
    ])
    const admin = f.workloads[0]
    expect(admin).toMatchObject({ service: 'admin', imageTag: 'v1.2', restarts: 4 })
    expect(admin.containers[0]).toMatchObject({ cpuRequest: 0.25, cpuLimit: 1, memoryRequest: 256 * 1024 ** 2, memoryLimit: 1024 ** 3 })
    expect(admin.pods.map(p => [p.name, p.ready, p.node])).toEqual([['admin-abc-1', true, 'core'], ['admin-abc-2', false, 'core']])
    expect(admin.cpuUsed).toBeCloseTo(0.15, 9)
    expect(admin.pods[1].cpu).toBeNull()
    expect(f.metrics).toBe(true)
  })

  it('reads volumes, certificates and the self-hosted database', () => {
    expect(f.storage).toEqual(
      expect.arrayContaining([
        { name: 'data', kind: 'hostPath', workload: 'flagship-postgres', size: null, storageClass: null, phase: null, path: '/var/lib/jeffi-pg/data', node: 'core' },
        expect.objectContaining({ name: 'redis-data', kind: 'pvc', size: 1024 ** 3, storageClass: 'local-path', phase: 'Bound' }),
      ])
    )
    expect(f.certificates).toEqual([{ name: 'wildcard-jeffistores', namespace: 'jeffi-edge', dnsNames: ['jeffistores.in', '*.jeffistores.in'], ready: true, notAfter: '2027-02-01T00:00:00Z', renewalTime: '2027-01-01T00:00:00Z' }])
    expect(f.database).toMatchObject({ workload: 'flagship-postgres', ready: 1, desired: 1, node: 'core', dataPath: '/var/lib/jeffi-pg/data', volume: null })
  })

  it('keeps platform nodes only, with capacity, usage and the configured VM size (never an invented one)', () => {
    expect(f.nodes.map(n => n.name)).toEqual(['tenant-edge', 'core'])
    const [edge, core] = f.nodes
    expect(core).toMatchObject({ cloud: 'azure', role: 'core', arch: 'arm64', vmSize: 'Standard_E4ps_v6', disk: 132 * 1024 ** 3, pods: 3, kubelet: 'v1.31.0' })
    expect(core.cpu).toEqual({ capacity: 4, used: 0.5 })
    expect(edge).toMatchObject({ cloud: 'aws', vmSize: 't4g.small' })
    expect(edge.cpu.used).toBeNull()
    expect(f.secrets).toEqual({ provider: 'Azure Key Vault', vault: 'jeffi-prod-kv' })
  })

  it('has no usage without metrics-server', () => {
    const s = summarizeFlagship({ ...RAW, podMetrics: null, nodeMetrics: null }, { ...OPTS, vmSize: undefined, vault: 'kv-x' })
    expect(s.metrics).toBe(false)
    expect(s.workloads[0].cpuUsed).toBeNull()
    expect(s.nodes.find(n => n.name === 'core')!.vmSize).toBeNull()
    expect(s.secrets.vault).toBe('kv-x')
  })

  it('shows the managed server once the services use it, the pod staying among the workloads', () => {
    const host = 'jeffi-prod-pg.postgres.database.azure.com'
    const s = summarizeFlagship(RAW, { ...OPTS, managedDb: { host, version: '16.8', up: true } })
    expect(s.database).toEqual({ workload: host, engine: 'PostgreSQL (Azure flexible server)', imageTag: '16.8', ready: 1, desired: 1, node: null, dataPath: null, volume: null })
    expect(s.workloads.some(w => w.name === 'flagship-postgres')).toBe(true)
    expect(summarizeFlagship(RAW, { ...OPTS, managedDb: { host, version: null, up: false } }).database).toMatchObject({ ready: 0, desired: 1 })
  })
})

describe('managedDbHost', () => {
  it('names the managed server only', () => {
    expect(managedDbHost('postgresql://jeffi_app:p%40ss@jeffi-prod-pg.postgres.database.azure.com:5432/jeffi_stores?sslmode=require')).toBe('jeffi-prod-pg.postgres.database.azure.com')
    expect(managedDbHost('postgresql://jeffi_app:x@flagship-postgres.jeffi.svc.cluster.local:5432/jeffi_stores')).toBeNull()
    expect(managedDbHost('not a url')).toBeNull()
  })
})

describe('loadFlagshipInfra', () => {
  beforeEach(() => {
    resetFlagshipCache()
    vi.clearAllMocks()
    k8s.inCluster.mockReturnValue(true)
  })

  it('is null outside the cluster without touching k8s', async () => {
    k8s.inCluster.mockReturnValue(false)
    expect(await loadFlagshipInfra()).toBeNull()
    expect(k8s.list).not.toHaveBeenCalled()
  })

  it('reads the platform and edge namespaces, caches, and survives a missing StatefulSet grant', async () => {
    k8s.list.mockImplementation(async (kind: string, ns?: string) => {
      if (kind === 'StatefulSet') throw new Error('forbidden')
      if (kind === 'Deployment') return RAW.deployments
      if (kind === 'Certificate') return ns === 'jeffi-edge' ? RAW.certs : []
      if (kind === 'Node') return RAW.nodes
      return []
    })
    const f = (await loadFlagshipInfra())!
    expect(f.workloads).toHaveLength(2)
    expect(f.certificates.map(c => c.name)).toEqual(['wildcard-jeffistores'])
    expect(f.metrics).toBe(false)
    const calls = k8s.list.mock.calls.length
    await loadFlagshipInfra()
    expect(k8s.list.mock.calls.length).toBe(calls)
  })

  it('is null (never throws) when the cluster can not be read', async () => {
    k8s.list.mockRejectedValue(new Error('down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await loadFlagshipInfra()).toBeNull()
  })
})
