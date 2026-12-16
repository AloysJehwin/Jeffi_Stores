import 'server-only'
import { request as httpsRequest } from 'node:https'
import { POOL_NODE_CAPACITY } from '@/lib/provisioning/tiers'
import { FLAGSHIP_SLUG, flagshipNamespace } from '@controller/lib/ecom/flagship-ids'
import { clusterConnection, type ClusterConnection } from './kubeconfig'

// The cluster as the Clouds & nodes page shows it: nodes (cloud, role, capacity, usage, readiness, pods) and
// where each store's pods run. GET only, one read of each list, cached 30 s. One k3s cluster spans the Azure core
// and the AWS edge and store servers (over Tailscale).

export type Cloud = 'aws' | 'azure' | 'unknown'

export interface NodeRow {
  name: string
  cloud: Cloud
  /** jeffi.io/role (core | edge | dedicated | pool-basic), else control-plane / worker. */
  role: string
  /** Store the node is dedicated to (jeffi.io/tenant). */
  tenant: string | null
  /** Runs Jeffi Stores' pods (its namespace on the platform core). */
  flagship: boolean
  instanceType: string | null
  region: string | null
  zone: string | null
  ready: boolean
  unschedulable: boolean
  kubelet: string | null
  createdAt: string | null
  /** Cores and bytes. */
  cpu: { capacity: number; allocatable: number; requested: number; used: number | null }
  memory: { capacity: number; allocatable: number; requested: number; used: number | null }
  pods: { running: number; capacity: number }
  /** Stores a pool node may hold (jeffi.io/pool-capacity, capped at POOL_NODE_CAPACITY); null off the pool. */
  poolCapacity: number | null
}

export interface ClusterSnapshot {
  connected: true
  name: string
  mode: ClusterConnection['mode']
  server: string
  version: string | null
  at: string
  nodes: NodeRow[]
  /** Store slug → nodes its pods run on. */
  storeNodes: Record<string, string[]>
  /** Store slug → { ready, total } pods. */
  storePods: Record<string, { ready: number; total: number }>
  /** Stores whose namespace says they share the pool. */
  poolStores: string[]
  /** metrics-server answered (usage columns). */
  metrics: boolean
}

export interface ClusterUnavailable {
  connected: false
  reason: string
  kubeconfig: string | null
}

export type ClusterState = ClusterSnapshot | ClusterUnavailable

const TTL_MS = 30_000
const TIMEOUT_MS = 10_000

/** "250m" → 0.25, "2" → 2, "1500000n" → 0.0015. */
export function cpuCores(q: string | number | null | undefined): number {
  if (q === null || q === undefined || q === '') return 0
  const s = String(q)
  const m = /^([0-9.]+)([numk]?)$/.exec(s)
  if (!m) return 0
  const n = Number(m[1])
  return m[2] === 'm' ? n / 1e3 : m[2] === 'u' ? n / 1e6 : m[2] === 'n' ? n / 1e9 : m[2] === 'k' ? n * 1e3 : n
}

const MEM_UNITS: Record<string, number> = {
  '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4,
}

/** "16Gi" → bytes. */
export function memBytes(q: string | number | null | undefined): number {
  if (q === null || q === undefined || q === '') return 0
  const m = /^([0-9.]+)([kMGT]i?)?$/.exec(String(q))
  if (!m) return 0
  return Number(m[1]) * (MEM_UNITS[m[2] ?? ''] ?? 1)
}

/** jeffi.io/cloud, else the provider id, else AWS for store servers (the only place stores are built today). */
export function nodeCloud(node: any): Cloud {
  const l = node?.metadata?.labels ?? {}
  const label = l['jeffi.io/cloud']
  if (label === 'aws' || label === 'azure') return label
  const pid: string = node?.spec?.providerID ?? ''
  if (pid.startsWith('aws://')) return 'aws'
  if (pid.startsWith('azure://')) return 'azure'
  if (['dedicated', 'pool-basic', 'edge'].includes(l['jeffi.io/role'])) return 'aws'
  return 'unknown'
}

export function nodeRole(node: any): string {
  const l = node?.metadata?.labels ?? {}
  if (l['jeffi.io/role']) return l['jeffi.io/role']
  if ('node-role.kubernetes.io/control-plane' in l || 'node-role.kubernetes.io/master' in l) return 'control-plane'
  return 'worker'
}

const nodeReady = (n: any) => !!n?.status?.conditions?.some((c: any) => c.type === 'Ready' && c.status === 'True')
const podReady = (p: any) => p.status?.phase === 'Running' && !!p.status?.conditions?.some((c: any) => c.type === 'Ready' && c.status === 'True')
const live = (p: any) => !p.metadata?.deletionTimestamp && !['Succeeded', 'Failed'].includes(p.status?.phase)

function podRequests(p: any): { cpu: number; mem: number } {
  let cpu = 0
  let mem = 0
  for (const c of p.spec?.containers ?? []) {
    cpu += cpuCores(c.resources?.requests?.cpu)
    mem += memBytes(c.resources?.requests?.memory)
  }
  // Init containers run before the rest: the pod reserves the larger of the two.
  for (const c of p.spec?.initContainers ?? []) {
    cpu = Math.max(cpu, cpuCores(c.resources?.requests?.cpu))
    mem = Math.max(mem, memBytes(c.resources?.requests?.memory))
  }
  return { cpu, mem }
}

/** Pure: the page's view of the raw lists. */
export function summarize(
  raw: { nodes: any[]; pods: any[]; namespaces: any[]; metrics: any[] | null; version: string | null },
  conn: Pick<ClusterConnection, 'name' | 'mode' | 'server'>,
  at = new Date()
): ClusterSnapshot {
  const usage = new Map<string, { cpu: number; mem: number }>()
  for (const m of raw.metrics ?? []) usage.set(m.metadata?.name, { cpu: cpuCores(m.usage?.cpu), mem: memBytes(m.usage?.memory) })

  const perNode = new Map<string, { running: number; cpu: number; mem: number }>()
  const storeNodes: Record<string, Set<string>> = {}
  const storePods: Record<string, { ready: number; total: number }> = {}
  for (const p of raw.pods) {
    if (!live(p)) continue
    const node = p.spec?.nodeName
    if (node) {
      const r = podRequests(p)
      const n = perNode.get(node) ?? { running: 0, cpu: 0, mem: 0 }
      n.running++
      n.cpu += r.cpu
      n.mem += r.mem
      perNode.set(node, n)
    }
    const ns: string = p.metadata?.namespace ?? ''
    const platform = ns === flagshipNamespace()
    const slug = platform ? FLAGSHIP_SLUG : p.metadata?.labels?.['jeffi.io/tenant']
    if (slug && (platform || ns.startsWith('tenant-'))) {
      ;(storeNodes[slug] ??= new Set()).add(node ?? '')
      const s = (storePods[slug] ??= { ready: 0, total: 0 })
      s.total++
      if (podReady(p)) s.ready++
    }
  }

  const nodes: NodeRow[] = raw.nodes.map(n => {
    const l = n.metadata?.labels ?? {}
    const name: string = n.metadata?.name ?? ''
    const cap = n.status?.capacity ?? {}
    const alloc = n.status?.allocatable ?? cap
    const u = usage.get(name)
    const pn = perNode.get(name)
    const pool = l['jeffi.io/pool'] === 'basic'
    const pc = Number(l['jeffi.io/pool-capacity'])
    return {
      name,
      cloud: nodeCloud(n),
      role: nodeRole(n),
      tenant: l['jeffi.io/tenant'] ?? null,
      flagship: !!storeNodes[FLAGSHIP_SLUG]?.has(name),
      instanceType: l['node.kubernetes.io/instance-type'] ?? l['beta.kubernetes.io/instance-type'] ?? null,
      region: l['topology.kubernetes.io/region'] ?? null,
      zone: l['topology.kubernetes.io/zone'] ?? null,
      ready: nodeReady(n),
      unschedulable: !!n.spec?.unschedulable,
      kubelet: n.status?.nodeInfo?.kubeletVersion ?? null,
      createdAt: n.metadata?.creationTimestamp ?? null,
      cpu: { capacity: cpuCores(cap.cpu), allocatable: cpuCores(alloc.cpu), requested: pn?.cpu ?? 0, used: u ? u.cpu : null },
      memory: { capacity: memBytes(cap.memory), allocatable: memBytes(alloc.memory), requested: pn?.mem ?? 0, used: u ? u.mem : null },
      pods: { running: pn?.running ?? 0, capacity: Number(alloc.pods ?? cap.pods ?? 0) || 0 },
      poolCapacity: pool ? (Number.isInteger(pc) && pc >= 0 ? Math.min(pc, POOL_NODE_CAPACITY) : POOL_NODE_CAPACITY) : null,
    }
  })
  nodes.sort((a, b) => a.cloud.localeCompare(b.cloud) || ROLE_ORDER(a.role) - ROLE_ORDER(b.role) || a.name.localeCompare(b.name))

  // Same rule as tenant-compute's onPool: the placement label, else the old Basic plan label.
  const poolStores = raw.namespaces
    .filter(ns => {
      const l = ns.metadata?.labels ?? {}
      return l['jeffi.io/placement'] ? l['jeffi.io/placement'] === 'pool' : l['jeffi.io/plan'] === 'basic'
    })
    .map(ns => ns.metadata?.labels?.['jeffi.io/tenant'] ?? String(ns.metadata?.name ?? '').replace(/^tenant-/, ''))

  return {
    connected: true,
    name: conn.name,
    mode: conn.mode,
    server: conn.server,
    version: raw.version,
    at: at.toISOString(),
    nodes,
    storeNodes: Object.fromEntries(Object.entries(storeNodes).map(([k, v]) => [k, [...v].filter(Boolean).sort()])),
    storePods,
    poolStores,
    metrics: raw.metrics !== null,
  }
}

const ROLE_ORDER = (r: string) => ['core', 'control-plane', 'edge', 'pool-basic', 'dedicated'].indexOf(r) + 1 || 9

function get(conn: ClusterConnection, path: string): Promise<any> {
  const url = new URL(conn.server + path)
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        host: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: 'GET',
        ca: conn.ca,
        cert: conn.cert,
        key: conn.key,
        rejectUnauthorized: !conn.insecure,
        timeout: TIMEOUT_MS,
        headers: { Accept: 'application/json', ...(conn.token ? { Authorization: `Bearer ${conn.token}` } : {}) },
      },
      res => {
        let data = ''
        res.on('data', c => (data += c))
        res.on('end', () => {
          const status = res.statusCode || 0
          if (status >= 200 && status < 300) {
            try {
              return resolve(data ? JSON.parse(data) : null)
            } catch {
              return reject(new Error(`GET ${path}: not JSON`))
            }
          }
          reject(new Error(`GET ${path}: ${status}`))
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error(`GET ${path}: timeout`)))
    req.on('error', reject)
    req.end()
  })
}

/** One GET against the cluster (the pod's ServiceAccount, or INFRA_KUBECONFIG); rejects when it can't be reached. */
export async function clusterGet(path: string): Promise<any> {
  const c = await clusterConnection()
  if (!c.ok) throw new Error(c.reason)
  return get(c.conn, path)
}

async function read(conn: ClusterConnection): Promise<ClusterSnapshot> {
  const items = (r: any) => (Array.isArray(r?.items) ? r.items : [])
  const [nodes, pods, namespaces, metrics, version] = await Promise.all([
    get(conn, '/api/v1/nodes').then(items),
    get(conn, '/api/v1/pods').then(items),
    get(conn, `/api/v1/namespaces?labelSelector=${encodeURIComponent('jeffi.io/tier=tenant')}`).then(items),
    // metrics-server is optional: no usage columns without it.
    get(conn, '/apis/metrics.k8s.io/v1beta1/nodes').then(items, () => null),
    get(conn, '/version').then((v: any) => (v?.gitVersion as string) ?? null, () => null),
  ])
  return summarize({ nodes, pods, namespaces, metrics, version }, conn)
}

let cache: { at: number; state: ClusterState } | null = null
let inflight: Promise<ClusterState> | null = null

/** The cluster, or why it can't be read. Never throws. */
export async function getCluster(opts: { fresh?: boolean } = {}): Promise<ClusterState> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.state
  inflight ??= (async (): Promise<ClusterState> => {
    const c = await clusterConnection()
    if (!c.ok) return { connected: false, reason: c.reason, kubeconfig: c.kubeconfig }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        read(c.conn),
        new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS} ms`)), TIMEOUT_MS))),
      ])
    } catch (e) {
      return { connected: false, reason: `${c.conn.server} unreachable: ${(e as Error).message}`, kubeconfig: c.conn.mode === 'kubeconfig' ? process.env.INFRA_KUBECONFIG ?? null : null }
    } finally {
      clearTimeout(timer)
    }
  })()
    .then(state => {
      cache = { at: Date.now(), state }
      return state
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Tests only. */
export function resetClusterCache() {
  cache = null
  inflight = null
}
