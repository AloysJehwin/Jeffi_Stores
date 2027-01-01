import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const refresh = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
const confirm = vi.hoisted(() => vi.fn())
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@controller/components/admin/ecom/pipeline/PipelineView', () => ({
  PipelineView: ({ tenantId }: { tenantId: string }) => createElement('div', { 'data-testid': 'pipeline' }, tenantId),
}))

import CapacityPanel from '@controller/components/controller/infrastructure/CapacityPanel'
import CloudsPanel from '@controller/components/controller/infrastructure/CloudsPanel'
import NodesPanel, { ClusterNotConnected } from '@controller/components/controller/infrastructure/NodesPanel'
import ProvisioningPanel, { jobBadge } from '@controller/components/controller/infrastructure/ProvisioningPanel'
import SetupCheckCard from '@controller/components/controller/infrastructure/SetupCheckCard'
import StoresPanel from '@controller/components/controller/infrastructure/StoresPanel'
import UsageBar from '@controller/components/controller/infrastructure/UsageBar'
import type { CapacityView, CloudView, QueueJob, StoreGroup, StorePlacement } from '@controller/lib/infrastructure/load'
import type { ClusterState, NodeRow } from '@controller/lib/infrastructure/cluster'

beforeEach(() => {
  vi.clearAllMocks()
  confirm.mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('UsageBar', () => {
  it('sets valuenow from part over whole and shows the label', () => {
    render(<UsageBar part={3} whole={4} label="3 of 4 cores" />)
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('75')
    expect(screen.getByText('3 of 4 cores')).toBeTruthy()
  })

  it('draws no fill and no valuenow when whole is 0 or null', () => {
    for (const whole of [0, null]) {
      const { container, unmount } = render(<UsageBar part={2} whole={whole} label="n/a" />)
      const meter = screen.getByRole('meter')
      expect(meter.hasAttribute('aria-valuenow')).toBe(false)
      expect(container.querySelector('[role="meter"] > span')).toBeNull()
      expect(screen.getByText('n/a')).toBeTruthy()
      unmount()
    }
  })

  it('names the meter by title when given', () => {
    render(<UsageBar part={1} whole={2} label="1 of 2" title="Capacity 2" />)
    expect(screen.getByRole('meter').getAttribute('aria-label')).toBe('Capacity 2')
  })
})

const cloud = (o: Partial<CloudView> = {}): CloudView => ({
  id: 'aws',
  label: 'AWS',
  runs: 'Store servers',
  account: { label: 'Account', value: '123456789012' },
  regions: ['us-east-1', 'ap-south-1'],
  status: 'healthy',
  statusNote: 'All nodes ready',
  nodes: { ready: 2, total: 3 },
  stores: 4,
  flagship: false,
  mtd: { inr: 1234, note: 'List price' },
  ...o,
})

describe('CloudsPanel', () => {
  it('renders one card per cloud with account, regions, nodes and cost', () => {
    render(<CloudsPanel clouds={[cloud(), cloud({ id: 'azure', label: 'Azure', account: { label: 'Subscription', value: null }, regions: [], status: 'no_nodes', nodes: null, stores: 0, mtd: { inr: null, note: 'Not billed here' } })]} />)
    expect(screen.getByText('AWS')).toBeTruthy()
    expect(screen.getByText('Azure')).toBeTruthy()
    expect(screen.getByText('123456789012')).toBeTruthy()
    expect(screen.getByText('Not recorded')).toBeTruthy()
    expect(screen.getByText('Subscription')).toBeTruthy()
    expect(screen.getByText('us-east-1, ap-south-1')).toBeTruthy()
    expect(screen.getByText('2 of 3 ready')).toBeTruthy()
    expect(screen.getAllByText('All nodes ready').length).toBe(2)
    expect(screen.getByText('₹1,234')).toBeTruthy()
    expect(screen.getByText('List price')).toBeTruthy()
    expect(screen.getByText('Not billed here')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3)
    expect(screen.getByText('0')).toBeTruthy()
    expect(screen.getByRole('link', { name: '4' }).getAttribute('href')).toBe('/infrastructure?tab=stores')
  })

  it.each([
    ['healthy', 'Healthy'],
    ['degraded', 'Degraded'],
    ['no_nodes', 'No nodes'],
    ['unknown', 'Unknown'],
  ] as const)('labels the %s status', (status, label) => {
    render(<CloudsPanel clouds={[cloud({ status })]} />)
    expect(screen.getByText(label)).toBeTruthy()
  })
})

const node = (o: Partial<NodeRow> = {}): NodeRow => ({
  name: 'node-1',
  cloud: 'aws',
  role: 'core',
  tenant: null,
  instanceType: 't3.large',
  region: 'us-east-1',
  zone: 'us-east-1a',
  ready: true,
  unschedulable: false,
  kubelet: 'v1.30',
  createdAt: null,
  cpu: { capacity: 4, allocatable: 3.8, requested: 1, used: 2 },
  memory: { capacity: 8 * 1024 ** 3, allocatable: 7 * 1024 ** 3, requested: 2 * 1024 ** 3, used: null },
  pods: { running: 12, capacity: 110 },
  poolCapacity: null,
  flagship: false,
  ...o,
})

const connected = (nodes: NodeRow[], o: Record<string, unknown> = {}): ClusterState =>
  ({ connected: true, name: 'jeffi', mode: 'kubeconfig', server: 'https://10.0.0.1:6443', version: 'v1.30.2', at: '2026-11-29T10:00:00Z', nodes, storeNodes: {}, storePods: {}, poolStores: [], metrics: true, ...o }) as ClusterState

describe('NodesPanel', () => {
  it('explains a cluster that is not connected, with the kubeconfig path', () => {
    render(<NodesPanel cluster={{ connected: false, reason: 'No credentials found', kubeconfig: '/etc/jeffi.yaml' }} />)
    expect(screen.getByText('Cluster not connected')).toBeTruthy()
    expect(screen.getByText('No credentials found')).toBeTruthy()
    expect(screen.getByText('INFRA_KUBECONFIG')).toBeTruthy()
    expect(screen.getByText(/now \/etc\/jeffi\.yaml/)).toBeTruthy()
  })

  it('omits the kubeconfig path when none is set', () => {
    render(<ClusterNotConnected reason="Timed out" kubeconfig={null} />)
    expect(screen.getByText('Timed out')).toBeTruthy()
    expect(screen.queryByText(/\(now /)).toBeNull()
  })

  it('shows the cluster and a row per node with role, readiness and pods', () => {
    render(
      <NodesPanel
        cluster={connected([
          node(),
          node({ name: 'node-2', role: 'edge', cloud: 'azure', zone: null, region: 'centralindia', pods: { running: 3, capacity: 0 } }),
          node({ name: 'node-3', role: 'dedicated', tenant: 'acme', ready: false }),
          node({ name: 'node-4', role: 'pool-basic', unschedulable: true }),
        ])}
      />,
    )
    expect(screen.getByText('Cluster jeffi')).toBeTruthy()
    expect(screen.getByText('https://10.0.0.1:6443')).toBeTruthy()
    expect(screen.getByText('v1.30.2')).toBeTruthy()
    expect(screen.getByText('3 of 4')).toBeTruthy()
    for (const n of ['node-1', 'node-2', 'node-3', 'node-4']) expect(screen.getByText(n)).toBeTruthy()
    expect(screen.getByText('Core')).toBeTruthy()
    expect(screen.getByText('Tenant edge')).toBeTruthy()
    expect(screen.getByText('Store server')).toBeTruthy()
    expect(screen.getByText('acme')).toBeTruthy()
    expect(screen.getByText('Shared pool')).toBeTruthy()
    expect(screen.getByText('Not ready')).toBeTruthy()
    expect(screen.getByText('Cordoned')).toBeTruthy()
    expect(screen.getAllByText('Ready').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('12 / 110').length).toBeGreaterThan(0)
    expect(screen.getByText('3 / —')).toBeTruthy()
    expect(screen.queryByText(/metrics-server did not answer/)).toBeNull()
  })

  it('hints about metrics-server when metrics did not answer', () => {
    render(<NodesPanel cluster={connected([node()], { metrics: false })} />)
    expect(screen.getByText(/metrics-server did not answer/)).toBeTruthy()
  })

  it('names the in-cluster read mode', () => {
    render(<NodesPanel cluster={connected([node()], { mode: 'in-cluster' })} />)
    expect(screen.getByText('ServiceAccount (in cluster)')).toBeTruthy()
  })
})

const store = (o: Partial<StorePlacement> = {}): StorePlacement => ({
  id: 't1',
  slug: 'acme',
  name: 'Acme Store',
  status: 'active',
  plan: 'pro',
  cloud: 'aws',
  region: 'us-east-1',
  placement: 'dedicated',
  database: 'dedicated',
  bucket: 'acme-bucket',
  nodes: ['node-3'],
  pods: { ready: 4, total: 5 },
  jobStatus: null,
  awsMonth: 5000,
  awsMtd: 1500,
  flagship: false,
  ...o,
})
const group = (stores: StorePlacement[], o: Partial<StoreGroup> = {}): StoreGroup => ({ key: 'aws|us-east-1', cloud: 'aws', region: 'us-east-1', cluster: 'jeffi', stores, ...o })

describe('StoresPanel', () => {
  it('shows an empty state without groups', () => {
    render(<StoresPanel groups={[]} connected />)
    expect(screen.getByText('No stores have infrastructure yet')).toBeTruthy()
  })

  it('groups stores by cloud and region with a cluster hint and links', () => {
    render(<StoresPanel groups={[group([store(), store({ id: 't2', slug: 'bolt', name: 'Bolt', database: 'shared', placement: 'pool' })])]} connected />)
    expect(screen.getByText('AWS · us-east-1')).toBeTruthy()
    expect(screen.getByText('Cluster jeffi · 2 stores')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Acme Store' }).getAttribute('href')).toBe('/tenants/t1')
    expect(screen.getAllByRole('link', { name: 'Instance' })[0].getAttribute('href')).toBe('/instances/t1')
    expect(screen.getByRole('link', { name: 'Instances' }).getAttribute('href')).toBe('/instances')
    expect(screen.getAllByText('node-3').length).toBeGreaterThan(0)
    expect(screen.getAllByText('4/5')).toHaveLength(2)
    expect(screen.getByText('Own RDS')).toBeTruthy()
    expect(screen.getByText('Shared host')).toBeTruthy()
    expect(screen.getByText('Own servers')).toBeTruthy()
    expect(screen.getByText('Shared pool')).toBeTruthy()
    expect(screen.getAllByText('₹1,500')).toHaveLength(2)
  })

  it('uses singular store and drops the region for local', () => {
    render(<StoresPanel groups={[group([store()], { cloud: 'local', region: 'local' })]} connected />)
    expect(screen.getByText('Local')).toBeTruthy()
    expect(screen.getByText('Cluster jeffi · 1 store')).toBeTruthy()
  })

  it('shows nodes only when connected', () => {
    const { unmount } = render(<StoresPanel groups={[group([store({ nodes: [] })])]} connected />)
    expect(screen.getByText('No pods')).toBeTruthy()
    unmount()
    render(<StoresPanel groups={[group([store()])]} connected={false} />)
    expect(screen.queryByText('node-3')).toBeNull()
    expect(screen.queryByText('No pods')).toBeNull()
  })

  it('dashes a missing database', () => {
    render(<StoresPanel groups={[group([store({ database: null, bucket: null, pods: null, placement: null })])]} connected />)
    expect(screen.queryByText('Own RDS')).toBeNull()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3)
  })
})

const capacity = (o: Partial<CapacityView> = {}): CapacityView => ({
  clouds: [
    { cloud: 'aws', quota: { label: 'EC2 On-Demand vCPUs', limit: 20, source: 'EC2_VCPU_QUOTA', used: 4, headroom: 16 }, cpu: { allocatable: 8, requested: 3 }, memory: { allocatable: 16 * 1024 ** 3, requested: 4 * 1024 ** 3 }, stores: null, flagship: false },
    { cloud: 'azure', quota: { label: 'Azure VM vCPUs', limit: null, source: null, used: 8, headroom: null }, cpu: null, memory: null, stores: null, flagship: false },
  ],
  pool: { nodes: 2, ready: 1, capacity: 10, stores: 4 },
  ...o,
})

describe('CapacityPanel', () => {
  it('shows quota use and headroom when known, Unknown when not', () => {
    render(<CapacityPanel capacity={capacity()} connected />)
    expect(screen.getByText('4 of 20 used · 16 left')).toBeTruthy()
    expect(screen.getByText('Quota from EC2_VCPU_QUOTA')).toBeTruthy()
    expect(screen.getByText('Unknown')).toBeTruthy()
    expect(screen.getByText(/8 in use by the cluster's servers/)).toBeTruthy()
    expect(screen.getByText('No quota recorded')).toBeTruthy()
    expect(screen.getByText('3 of 8 cores')).toBeTruthy()
  })

  it('says the quota is unknown while the cluster is not connected', () => {
    const c = capacity({ clouds: [{ cloud: 'aws', quota: { label: 'EC2 On-Demand vCPUs', limit: null, source: null, used: null, headroom: null }, cpu: null, memory: null, stores: null, flagship: false }], pool: null })
    render(<CapacityPanel capacity={c} connected={false} />)
    expect(screen.getByText(/cluster not connected/)).toBeTruthy()
    expect(screen.getByText('Unknown: the cluster is not connected.')).toBeTruthy()
  })

  it('notes a limit with unknown use', () => {
    const c = capacity({ clouds: [{ cloud: 'aws', quota: { label: 'EC2 On-Demand vCPUs', limit: 20, source: 'x', used: null, headroom: null }, cpu: null, memory: null, stores: null, flagship: false }] })
    render(<CapacityPanel capacity={c} connected={false} />)
    expect(screen.getByText('20 allowed · use unknown (cluster not connected)')).toBeTruthy()
  })

  it('shows the pool numbers', () => {
    render(<CapacityPanel capacity={capacity()} connected />)
    expect(screen.getByText('1 of 2')).toBeTruthy()
    expect(screen.getByText('4 of 10 seats')).toBeTruthy()
    expect(screen.getByText('6')).toBeTruthy()
  })

  it('says there are no pool servers when connected without a pool', () => {
    render(<CapacityPanel capacity={capacity({ pool: null })} connected />)
    expect(screen.getByText('No pool servers.')).toBeTruthy()
  })
})

const job = (o: Partial<QueueJob> = {}): QueueJob => ({
  id: 'j1',
  tenantId: 'tenant-1',
  slug: 'acme',
  name: 'Acme Store',
  tenantStatus: 'provisioning',
  plan: 'pro',
  status: 'running',
  step: 'ec2',
  stepLabel: 'Start the server',
  attempts: 2,
  lastError: null,
  createdAt: '2026-11-29T09:00:00Z',
  updatedAt: '2026-11-29T09:30:00Z',
  stepStartedAt: '2026-11-29T09:20:00Z',
  nextAttemptAt: null,
  stuck: false,
  stopped: false,
  rolledBack: false,
  canRetry: false,
  canCancel: false,
  retrySteps: [],
  ...o,
})

const stubFetch = (status = 200, body: unknown = {}) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('jobBadge', () => {
  it.each([
    [{ status: 'failed', stopped: true }, 'Cancelled'],
    [{ status: 'failed', rolledBack: true }, 'Rolled back'],
    [{ status: 'failed' }, 'Failed'],
    [{ status: 'running', stuck: true }, 'Stuck'],
    [{ status: 'running' }, 'Running'],
    [{ status: 'pending' }, 'Pending'],
  ] as const)('labels %j as %s', (o, label) => {
    expect(jobBadge(job(o as Partial<QueueJob>)).label).toBe(label)
  })
})

describe('ProvisioningPanel: can a new store be set up now', () => {
  it('asks on a press, and lists what stands in the way', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ checks: [{ id: 'server', ok: false, detail: 'no security group' }, { id: 'dns', ok: true, detail: '*.example → 1.2.3.4' }] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SetupCheckCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText('Not yet: 1 thing stands in the way.')).toBeTruthy()
    expect(screen.getByText('no security group')).toBeTruthy()
    expect(screen.getByText('Store addresses')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/ecom/infrastructure/setup-check', { method: 'POST' })
  })

  it('says so when the check itself fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    render(<ProvisioningPanel jobs={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The check did not run'))
  })
})

describe('ProvisioningPanel', () => {
  const mixed = () => [job(), job({ id: 'j2', slug: 'bolt', name: 'Bolt', status: 'failed', lastError: 'boom' })]

  it('defaults to In progress when there are live jobs and switches filters', () => {
    render(<ProvisioningPanel jobs={mixed()} />)
    expect(screen.getByText('Acme Store')).toBeTruthy()
    expect(screen.queryByText('Bolt')).toBeNull()
    expect(screen.getByRole('button', { name: 'In progress (1)' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Failed (1)' }))
    expect(screen.getByText('Bolt')).toBeTruthy()
    expect(screen.getByText('boom')).toBeTruthy()
    expect(screen.queryByText('Acme Store')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'All (2)' }))
    expect(screen.getByText('Acme Store')).toBeTruthy()
    expect(screen.getByText('Bolt')).toBeTruthy()
  })

  it('defaults to Failed when only failed jobs exist', () => {
    render(<ProvisioningPanel jobs={[job({ status: 'failed' })]} />)
    expect(screen.getByRole('button', { name: 'Failed (1)' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Acme Store')).toBeTruthy()
  })

  it('shows the empty state for each filter', () => {
    render(<ProvisioningPanel jobs={[]} />)
    expect(screen.getByText('Nothing is being built')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Failed (0)' }))
    expect(screen.getByText('No failed builds')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'All (0)' }))
    expect(screen.getByText('No builds in the queue')).toBeTruthy()
  })

  it('links the store to its provisioning tab', () => {
    render(<ProvisioningPanel jobs={[job()]} />)
    expect(screen.getByRole('link', { name: 'Acme Store' }).getAttribute('href')).toBe('/tenants/tenant-1?tab=provisioning')
  })

  it('shows Retry and Cancel only when allowed', () => {
    const { unmount } = render(<ProvisioningPanel jobs={[job()]} />)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    unmount()
    render(<ProvisioningPanel jobs={[job({ canRetry: true })]} />)
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    cleanup()
    render(<ProvisioningPanel jobs={[job({ canCancel: true })]} />)
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('retries after confirming, then toasts and refreshes', async () => {
    const fetchMock = stubFetch(200, { resumedFrom: 'ec2' })
    render(<ProvisioningPanel jobs={[job({ canRetry: true })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Retrying acme from ec2'))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/infrastructure/jobs/j1/retry')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{}')
    expect(refresh).toHaveBeenCalled()
  })

  it('does nothing when the confirmation is declined', async () => {
    confirm.mockResolvedValue(false)
    const fetchMock = stubFetch()
    render(<ProvisioningPanel jobs={[job({ canRetry: true })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(fetchMock).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('toasts the server error on a 409 and still refreshes', async () => {
    stubFetch(409, { error: 'Already running' })
    render(<ProvisioningPanel jobs={[job({ canRetry: true })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Already running'))
    expect(toast.success).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalled()
  })

  it('toasts a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    render(<ProvisioningPanel jobs={[job({ canRetry: true })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Network error'))
  })

  it('cancels with a danger confirmation that says it cannot be resumed', async () => {
    const fetchMock = stubFetch(200, {})
    render(<ProvisioningPanel jobs={[job({ canCancel: true })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Cancelled the build for acme'))
    const spec = confirm.mock.calls[0][0] as { title: string; message: string; variant: string }
    expect(spec.variant).toBe('danger')
    expect(spec.title).toContain('acme')
    expect(spec.message).toContain("can't be resumed")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/infrastructure/jobs/j1/cancel')
    expect(init.method).toBe('POST')
    expect(refresh).toHaveBeenCalled()
  })

  it('toasts a failed cancel', async () => {
    stubFetch(500, {})
    render(<ProvisioningPanel jobs={[job({ canCancel: true })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cancel failed'))
  })

  it('expands a row to show its pipeline, and collapses it again', () => {
    render(<ProvisioningPanel jobs={[job()]} />)
    expect(screen.queryByTestId('pipeline')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps of acme' }))
    expect(screen.getByTestId('pipeline').textContent).toBe('tenant-1')
    fireEvent.click(screen.getByRole('button', { name: 'Hide the steps of acme' }))
    expect(screen.queryByTestId('pipeline')).toBeNull()
  })

  it('offers an earlier-step retry that stays disabled until a different step is chosen', () => {
    const steps = [{ id: 'db', label: 'Create the database' }, { id: 'ec2', label: 'Start the server' }]
    render(<ProvisioningPanel jobs={[job({ canRetry: true, retrySteps: steps })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps of acme' }))
    expect(screen.getByText('Retry from an earlier step')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Retry from here' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('hides the earlier-step control with a single retry step', () => {
    render(<ProvisioningPanel jobs={[job({ canRetry: true, retrySteps: [{ id: 'ec2', label: 'Start the server' }] })]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show the steps of acme' }))
    expect(screen.queryByText('Retry from an earlier step')).toBeNull()
    expect(within(screen.getByTestId('pipeline').parentElement as HTMLElement).queryByText('Retry from here')).toBeNull()
  })
})
