import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@controller/components/admin/ecom/detail/FlagshipTables', () => ({
  cores: (v: number | null) => (v == null ? '—' : String(v)),
  WorkloadsTable: ({ workloads }: any) => <div data-testid="workloads">{workloads.length} workloads</div>,
  NodesTable: ({ nodes }: any) => <div data-testid="nodes">{nodes.length} nodes</div>,
  VolumesTable: ({ volumes }: any) => <div data-testid="volumes">{volumes.length} volumes</div>,
  CertificatesTable: ({ certs }: any) => <div data-testid="certs">{certs.length} certs</div>,
}))
vi.mock('@controller/components/admin/ecom/detail/DnsResyncButton', () => ({ default: () => <button type="button">Re-sync DNS</button> }))
vi.mock('@controller/components/admin/ecom/tabs/K8sWorkloadSection', () => ({ default: () => <div data-testid="k8s" /> }))
vi.mock('@controller/components/admin/ecom/detail/FleetTables', () => ({ ServersTable: () => <div /> }))

import InfrastructureTab from '@controller/components/admin/ecom/tabs/InfrastructureTab'
import KpiStrip from '@controller/components/admin/ecom/detail/KpiStrip'
import CostSummary from '@controller/components/admin/ecom/detail/CostSummary'

const COST = { priceMonth: 2000, priceHour: null, awsMonth: null, marginMonth: -12771.75, mtdEstimate: null, actualMtd: 4200, actualMonth: 14466.67, actualSources: ['azure'], actualByService: [{ service: 'Virtual Machines', provider: 'azure', inr: 3000 }, { service: 'Storage', provider: 'azure', inr: 1200 }] }
const flagship = {
  namespace: 'jeffi',
  metrics: true,
  workloads: [{ name: 'a', kind: 'Deployment', desired: 1, ready: 1, pods: [{ ready: true }], containers: [{ cpuRequest: 0.25, memoryRequest: 1024 ** 2 }], cpuUsed: 0.1, memoryUsed: 1024 }],
  nodes: [{ name: 'core', cloud: 'azure', ready: true, cpu: { capacity: 4 }, memory: { capacity: 32 * 1024 ** 3 } }],
  storage: [{}],
  certificates: [{}],
  database: { workload: 'flagship-postgres', engine: 'PostgreSQL (self-hosted)', ready: 1, desired: 1, node: 'core', dataPath: '/var/lib/jeffi-pg/data', volume: null, imageTag: '16' },
  secrets: { provider: 'Azure Key Vault', vault: 'jeffi-prod-kv' },
}
const d = (over: Record<string, any> = {}) =>
  ({
    t: { id: 'nil', kind: 'flagship', status: 'active', instance_state: 'running', plan: 'enterprise', created_at: '2026-01-01T00:00:00Z', billing_interval: 'monthly', subscription_status: 'active', service_types: ['store'] },
    job: null,
    cost: COST,
    row: { price_inr_month: null },
    fleet: { placement: null, pods: { ready: 13, total: 14 }, platform: { nodes: 2 } },
    fleetKnown: true,
    serversRunning: 0,
    isStore: true,
    spec: null,
    ...over,
  }) as any

describe('Jeffi Stores infrastructure', () => {
  it('shows clouds and nodes, workloads, database, storage, certificates, secrets and the real cost instead of the preset spec', () => {
    render(<InfrastructureTab d={d()} infra={{ isFlagship: true, flagship, domains: [], migrations: [], currentSha: null, spec: null } as any} />)
    expect(screen.getByText('Clouds & nodes')).toBeInTheDocument()
    expect(screen.getByTestId('nodes')).toHaveTextContent('1 nodes')
    expect(screen.getByTestId('workloads')).toHaveTextContent('1 workloads')
    expect(screen.getByText('PostgreSQL (self-hosted)')).toBeInTheDocument()
    expect(screen.getByText('/var/lib/jeffi-pg/data')).toBeInTheDocument()
    expect(screen.getByTestId('volumes')).toBeInTheDocument()
    expect(screen.getByTestId('certs')).toBeInTheDocument()
    expect(screen.getByText('jeffi-prod-kv')).toBeInTheDocument()
    expect(screen.getByText('Actual cost')).toBeInTheDocument()
    expect(screen.getByText('₹14,467')).toBeInTheDocument()
    expect(screen.getByText('Plan fee charged')).toBeInTheDocument()
    expect(screen.getByText('Virtual Machines')).toBeInTheDocument()
    expect(screen.queryByTestId('k8s')).toBeNull()
    expect(screen.getByRole('button', { name: 'Re-sync DNS' })).toBeInTheDocument()
  })

  it('says the cluster is unreadable instead of showing preset values, and never presents the plan fee as the cost', () => {
    render(<InfrastructureTab d={d({ cost: { ...COST, actualMtd: undefined, actualByService: undefined } })} infra={{ isFlagship: true, flagship: null, domains: [], migrations: [], currentSha: null, spec: null } as any} />)
    expect(screen.getByText(/unavailable here/)).toBeInTheDocument()
    expect(screen.getByText(/the plan fee is what it is charged, not what it costs/)).toBeInTheDocument()
    expect(screen.queryByTestId('k8s')).toBeNull()
  })

  it('KPI strip: nodes instead of servers, actual cost beside the plan fee', () => {
    const { unmount } = render(<KpiStrip d={d()} section="instance" />)
    expect(screen.getByText('2 nodes')).toBeInTheDocument()
    expect(screen.getByText('Actual cost')).toBeInTheDocument()
    expect(screen.getByText('₹4,200')).toBeInTheDocument()
    unmount()
    render(<KpiStrip d={d()} section="store" />)
    expect(screen.getByText('Plan fee / mo')).toBeInTheDocument()
    expect(screen.getByText(/₹14,467 projected/)).toBeInTheDocument()
  })

  it('cost summary leads with actual cost and labels the plan fee as charged', () => {
    render(<CostSummary d={d()} />)
    expect(screen.getByText('Actual cost, month to date')).toBeInTheDocument()
    expect(screen.getByText('Plan fee charged / month')).toBeInTheDocument()
    expect(screen.getByText('₹2,000')).toBeInTheDocument()
  })
})
