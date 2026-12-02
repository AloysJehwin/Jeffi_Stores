import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// DataTable reads these; stub them so the tables render without providers.
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn<(...a: any[]) => any>(), push: vi.fn<(...a: any[]) => any>(), replace: vi.fn<(...a: any[]) => any>() }),
  usePathname: () => '/tenants/nil',
  useSearchParams: () => new URLSearchParams(),
}))

import { WorkloadsTable, NodesTable, VolumesTable, CertificatesTable } from '@controller/components/admin/ecom/detail/FlagshipTables'
import { cores } from '@controller/components/admin/ecom/cells'
import FlagshipInfrastructure from '@controller/components/admin/ecom/detail/FlagshipInfrastructure'
import type { FlagshipInfra } from '@controller/lib/infrastructure/flagship'

const GiB = 1024 ** 3
const infra: FlagshipInfra = {
  at: '2026-12-02T06:00:00Z',
  namespace: 'jeffi',
  edgeNamespace: 'jeffi-edge',
  metrics: true,
  workloads: [
    {
      name: 'jeffi-stores-admin-service', service: 'admin', kind: 'Deployment', desired: 2, ready: 2, imageTag: 'v2.14.0', restarts: 1, cpuUsed: 0.12, memoryUsed: 0.5 * GiB,
      containers: [{ name: 'app', image: 'x:v2.14.0', cpuRequest: 0.25, cpuLimit: 1, memoryRequest: GiB, memoryLimit: 2 * GiB }],
      pods: [{ name: 'admin-1', phase: 'Running', ready: true, restarts: 1, node: 'core', startedAt: '2026-12-02T05:00:00Z', cpu: 0.06, memory: 0.25 * GiB }],
    },
    {
      name: 'flagship-postgres', service: null, kind: 'StatefulSet', desired: 1, ready: 1, imageTag: '16', restarts: 0, cpuUsed: null, memoryUsed: null,
      containers: [{ name: 'pg', image: 'postgres:16', cpuRequest: null, cpuLimit: null, memoryRequest: null, memoryLimit: null }],
      pods: [{ name: 'flagship-postgres-0', phase: 'Running', ready: true, restarts: 0, node: 'core', startedAt: null, cpu: null, memory: null }],
    },
  ],
  storage: [
    { name: 'redis-data', kind: 'pvc', workload: 'redis', size: GiB, storageClass: 'local-path', phase: 'Bound', path: null, node: null },
    { name: 'data', kind: 'hostPath', workload: 'flagship-postgres', size: null, storageClass: null, phase: null, path: '/var/lib/jeffi-pg/data', node: 'core' },
  ],
  certificates: [{ name: 'wildcard-jeffistores', namespace: 'jeffi-edge', dnsNames: ['*.jeffistores.in', 'jeffistores.in'], ready: true, notAfter: '2027-02-28T00:00:00Z', renewalTime: '2027-01-29T00:00:00Z' }],
  nodes: [
    { name: 'core', cloud: 'azure', role: 'core', arch: 'arm64', ready: true, kubelet: 'v1.31.4+k3s1', createdAt: '2026-11-28T00:00:00Z', vmSize: 'Standard_E4ps_v6', cpu: { capacity: 4, used: 1.2 }, memory: { capacity: 32 * GiB, used: 12 * GiB }, disk: 132 * 1e9, pods: 24 },
    { name: 'tenant-edge', cloud: 'aws', role: 'edge', arch: 'arm64', ready: true, kubelet: null, createdAt: null, vmSize: null, cpu: { capacity: 2, used: null }, memory: { capacity: 2 * GiB, used: null }, disk: null, pods: 3 },
  ],
  database: { workload: 'flagship-postgres', engine: 'PostgreSQL (self-hosted)', ready: 1, desired: 1, node: 'core', dataPath: '/var/lib/jeffi-pg/data', volume: null, imageTag: '16' } as any,
  secrets: { provider: 'Azure Key Vault', vault: 'jeffi-prod-kv' },
}

describe('Jeffi Stores infrastructure tables', () => {
  it('formats cores as millicores below one', () => {
    expect(cores(0.25)).toBe('250m')
    expect(cores(2)).toBe('2')
    expect(cores(null)).toBe('—')
  })

  it('lists every workload, node, volume and certificate', () => {
    render(
      <>
        <WorkloadsTable workloads={infra.workloads} />
        <NodesTable nodes={infra.nodes} />
        <VolumesTable volumes={infra.storage} />
        <CertificatesTable certs={infra.certificates} />
      </>
    )
    expect(screen.getAllByText('jeffi-stores-admin-service').length).toBeGreaterThan(0)
    expect(screen.getAllByText('flagship-postgres').length).toBeGreaterThan(0)
    expect(screen.getAllByText('tenant-edge').length).toBeGreaterThan(0)
    expect(screen.getAllByText('redis-data').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/\/var\/lib\/jeffi-pg\/data/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/\*\.jeffistores\.in/).length).toBeGreaterThan(0)
  })

  it('shows empty states', () => {
    render(<WorkloadsTable workloads={[]} />)
    expect(screen.getByText('No workloads found in the platform namespace.')).toBeInTheDocument()
  })
})

describe('FlagshipInfrastructure', () => {
  const d = { t: { id: 'nil', kind: 'flagship', status: 'active' }, cost: { priceMonth: 2000, actualMtd: 4200, actualMonth: 14466.67, actualSources: ['azure'], actualByService: [] }, fleet: null, isStore: true, spec: null } as any

  it('renders the real cluster: clouds and nodes, workloads, database, storage, certificates and Key Vault', () => {
    render(<FlagshipInfrastructure d={d} infra={{ isFlagship: true, flagship: infra, domains: [], migrations: [], currentSha: null, spec: null } as any} />)
    expect(screen.getByText('Clouds & nodes')).toBeInTheDocument()
    expect(screen.getAllByText('jeffi-stores-admin-service').length).toBeGreaterThan(0)
    expect(screen.getByText('PostgreSQL (self-hosted)')).toBeInTheDocument()
    expect(screen.getByText('jeffi-prod-kv')).toBeInTheDocument()
  })

  it('says the cluster is unreadable rather than inventing values', () => {
    render(<FlagshipInfrastructure d={d} infra={{ isFlagship: true, flagship: null, domains: [], migrations: [], currentSha: null, spec: null } as any} />)
    expect(screen.getByText(/unavailable here/)).toBeInTheDocument()
  })
})
