import 'server-only'
import { flagshipEdgeNamespace, flagshipNamespace } from '@controller/lib/ecom/flagship-ids'
import { cpuCores, memBytes, clusterGet, nodeCloud, nodeRole, type Cloud } from './cluster'
import { managedDbHost } from './flagship-db'

// What Jeffi Stores (the flagship tenant) runs, read from the cluster it lives in: every Deployment and StatefulSet in its
// namespace, their pods and live usage, volumes, TLS certificates and the nodes under them. It has no tenant_infra or
// tenant_compute row (the release pipeline deploys it), so this is the only source. Cached 30 s; only in-cluster, like
// fleet.ts, since the k8s client has no kubeconfig fallback and a Mac's default context is another cluster.

export interface FlagshipContainer {
  name: string
  image: string
  /** Cores and bytes; null when unset. */
  cpuRequest: number | null
  cpuLimit: number | null
  memoryRequest: number | null
  memoryLimit: number | null
}

export interface FlagshipPod {
  name: string
  phase: string
  ready: boolean
  restarts: number
  node: string | null
  startedAt: string | null
  /** metrics.k8s.io usage: cores and bytes; null without metrics-server. */
  cpu: number | null
  memory: number | null
}

export interface FlagshipWorkload {
  name: string
  /** jeffi.io/service label. */
  service: string | null
  kind: 'Deployment' | 'StatefulSet'
  desired: number
  ready: number
  /** Tag (or digest) of the first container's image. */
  imageTag: string | null
  containers: FlagshipContainer[]
  pods: FlagshipPod[]
  restarts: number
  cpuUsed: number | null
  memoryUsed: number | null
}

export interface FlagshipVolume {
  name: string
  kind: 'pvc' | 'hostPath'
  /** The Deployment or StatefulSet mounting it. */
  workload: string | null
  /** Bytes; null for a hostPath (the disk's size is the node's). */
  size: number | null
  storageClass: string | null
  phase: string | null
  path: string | null
  node: string | null
}

export interface FlagshipCert {
  name: string
  namespace: string
  dnsNames: string[]
  ready: boolean
  notAfter: string | null
  renewalTime: string | null
}

export interface FlagshipNode {
  name: string
  cloud: Cloud
  role: string
  arch: string | null
  ready: boolean
  kubelet: string | null
  createdAt: string | null
  /** From AZURE_CORE_VM_SIZE for the Azure core node, else the node's instance-type label unless it is the generic "k3s". */
  vmSize: string | null
  cpu: { capacity: number; used: number | null }
  memory: { capacity: number; used: number | null }
  /** Bytes of ephemeral storage the kubelet reports. */
  disk: number | null
  pods: number
}

export interface FlagshipDatabase {
  workload: string
  engine: string
  imageTag: string | null
  ready: number
  desired: number
  node: string | null
  dataPath: string | null
  /** PVC mounted for data, if the data isn't on a hostPath. */
  volume: string | null
}

export interface FlagshipInfra {
  at: string
  namespace: string
  edgeNamespace: string
  workloads: FlagshipWorkload[]
  storage: FlagshipVolume[]
  certificates: FlagshipCert[]
  nodes: FlagshipNode[]
  database: FlagshipDatabase | null
  secrets: { provider: string; vault: string }
  /** metrics-server answered (usage columns). */
  metrics: boolean
}

const TTL_MS = 30_000
const TIMEOUT_MS = 10_000
let cache: { at: number; value: FlagshipInfra | null } | null = null
let inflight: Promise<FlagshipInfra | null> | null = null
let warned = false


const qty = (v: unknown, f: (q: string) => number): number | null => (v == null || v === '' ? null : f(String(v)))
const imageTag = (image: string | undefined): string | null => {
  if (!image) return null
  const last = image.split('/').pop() ?? image
  return last.includes('@') ? last.split('@')[1].slice(0, 19) : (last.split(':')[1] ?? 'latest')
}

/** Pods belong to a StatefulSet directly, or to a Deployment through its ReplicaSet (name minus the hash). */
function ownerWorkload(pod: any): string | null {
  const o = (pod.metadata?.ownerReferences ?? [])[0]
  if (!o) return null
  return o.kind === 'ReplicaSet' ? String(o.name).replace(/-[a-z0-9]+$/, '') : String(o.name)
}

export function summarizeWorkload(w: any, kind: FlagshipWorkload['kind'], pods: any[], podUsage: Map<string, { cpu: number; mem: number }>): FlagshipWorkload {
  const containers: FlagshipContainer[] = (w.spec?.template?.spec?.containers ?? []).map((c: any) => ({
    name: c.name,
    image: c.image ?? '',
    cpuRequest: qty(c.resources?.requests?.cpu, cpuCores),
    cpuLimit: qty(c.resources?.limits?.cpu, cpuCores),
    memoryRequest: qty(c.resources?.requests?.memory, memBytes),
    memoryLimit: qty(c.resources?.limits?.memory, memBytes),
  }))
  const rows: FlagshipPod[] = pods.map(p => {
    const u = podUsage.get(p.metadata?.name)
    return {
      name: p.metadata?.name,
      phase: p.status?.phase ?? 'Unknown',
      ready: p.status?.phase === 'Running' && !!p.status?.conditions?.some((c: any) => c.type === 'Ready' && c.status === 'True'),
      restarts: (p.status?.containerStatuses ?? []).reduce((n: number, c: any) => n + (c.restartCount ?? 0), 0),
      node: p.spec?.nodeName ?? null,
      startedAt: p.status?.startTime ?? null,
      cpu: u ? u.cpu : null,
      memory: u ? u.mem : null,
    }
  })
  const used = rows.filter(r => r.cpu != null)
  return {
    name: w.metadata?.name,
    service: w.metadata?.labels?.['jeffi.io/service'] ?? null,
    kind,
    desired: w.spec?.replicas ?? 0,
    ready: w.status?.readyReplicas ?? 0,
    imageTag: imageTag(containers[0]?.image),
    containers,
    pods: rows,
    restarts: rows.reduce((n, r) => n + r.restarts, 0),
    cpuUsed: used.length ? used.reduce((n, r) => n + (r.cpu ?? 0), 0) : null,
    memoryUsed: used.length ? used.reduce((n, r) => n + (r.memory ?? 0), 0) : null,
  }
}

/** Pure: the raw lists into the view. */
export function summarizeFlagship(
  raw: { deployments: any[]; statefulSets: any[]; pods: any[]; pvcs: any[]; certs: any[]; nodes: any[]; podMetrics: any[] | null; nodeMetrics: any[] | null },
  opts: { namespace: string; edgeNamespace: string; vmSize?: string; vault?: string; managedDb?: ManagedDb },
  at = new Date()
): FlagshipInfra {
  const podUsage = new Map<string, { cpu: number; mem: number }>()
  for (const m of raw.podMetrics ?? [])
    podUsage.set(m.metadata?.name, {
      cpu: (m.containers ?? []).reduce((n: number, c: any) => n + cpuCores(c.usage?.cpu), 0),
      mem: (m.containers ?? []).reduce((n: number, c: any) => n + memBytes(c.usage?.memory), 0),
    })
  const nodeUsage = new Map<string, { cpu: number; mem: number }>()
  for (const m of raw.nodeMetrics ?? []) nodeUsage.set(m.metadata?.name, { cpu: cpuCores(m.usage?.cpu), mem: memBytes(m.usage?.memory) })

  const live = raw.pods.filter(p => !p.metadata?.deletionTimestamp && !['Succeeded', 'Failed'].includes(p.status?.phase))
  const podsOf = (name: string) => live.filter(p => ownerWorkload(p) === name)
  const workloads = [
    ...raw.deployments.map(d => summarizeWorkload(d, 'Deployment', podsOf(d.metadata?.name), podUsage)),
    ...raw.statefulSets.map(s => summarizeWorkload(s, 'StatefulSet', podsOf(s.metadata?.name), podUsage)),
  ].sort((a, b) => (a.service ?? a.name).localeCompare(b.service ?? b.name) || a.name.localeCompare(b.name))

  const storage: FlagshipVolume[] = []
  const claimOwner = new Map<string, string>()
  const nodeOfWorkload = (name: string) => podsOf(name)[0]?.spec?.nodeName ?? null
  for (const w of [...raw.deployments, ...raw.statefulSets]) {
    const name: string = w.metadata?.name
    for (const v of w.spec?.template?.spec?.volumes ?? []) {
      if (v.persistentVolumeClaim?.claimName) claimOwner.set(v.persistentVolumeClaim.claimName, name)
      if (v.hostPath?.path)
        storage.push({ name: v.name, kind: 'hostPath', workload: name, size: null, storageClass: null, phase: null, path: v.hostPath.path, node: nodeOfWorkload(name) })
    }
    // StatefulSet claim templates produce PVCs named <template>-<set>-<ordinal>.
    for (const t of w.spec?.volumeClaimTemplates ?? []) claimOwner.set(`${t.metadata?.name}-${name}`, name)
  }
  for (const c of raw.pvcs) {
    const name: string = c.metadata?.name
    const owner = claimOwner.get(name) ?? [...claimOwner].find(([k]) => name.startsWith(`${k}-`))?.[1] ?? null
    storage.push({
      name,
      kind: 'pvc',
      workload: owner,
      size: qty(c.status?.capacity?.storage ?? c.spec?.resources?.requests?.storage, memBytes),
      storageClass: c.spec?.storageClassName ?? null,
      phase: c.status?.phase ?? null,
      path: null,
      node: owner ? nodeOfWorkload(owner) : null,
    })
  }

  const certificates: FlagshipCert[] = raw.certs.map(c => ({
    name: c.metadata?.name,
    namespace: c.metadata?.namespace ?? '',
    dnsNames: c.spec?.dnsNames ?? [],
    ready: !!c.status?.conditions?.some((x: any) => x.type === 'Ready' && x.status === 'True'),
    notAfter: c.status?.notAfter ?? null,
    renewalTime: c.status?.renewalTime ?? null,
  }))

  const podCount = new Map<string, number>()
  for (const p of live) if (p.spec?.nodeName) podCount.set(p.spec.nodeName, (podCount.get(p.spec.nodeName) ?? 0) + 1)
  const running = new Set(live.map(p => p.spec?.nodeName).filter(Boolean))
  const nodes: FlagshipNode[] = raw.nodes
    .filter(n => running.has(n.metadata?.name) || ['core', 'edge', 'control-plane'].includes(nodeRole(n)))
    .map(n => {
      const l = n.metadata?.labels ?? {}
      const name: string = n.metadata?.name
      const cloud = nodeCloud(n)
      const role = nodeRole(n)
      const label: string | undefined = l['node.kubernetes.io/instance-type'] ?? l['beta.kubernetes.io/instance-type']
      const u = nodeUsage.get(name)
      return {
        name,
        cloud,
        role,
        arch: l['kubernetes.io/arch'] ?? n.status?.nodeInfo?.architecture ?? null,
        ready: !!n.status?.conditions?.some((c: any) => c.type === 'Ready' && c.status === 'True'),
        kubelet: n.status?.nodeInfo?.kubeletVersion ?? null,
        createdAt: n.metadata?.creationTimestamp ?? null,
        vmSize: cloud === 'azure' && role === 'core' && opts.vmSize ? opts.vmSize : label && label !== 'k3s' ? label : null,
        cpu: { capacity: cpuCores(n.status?.capacity?.cpu), used: u ? u.cpu : null },
        memory: { capacity: memBytes(n.status?.capacity?.memory), used: u ? u.mem : null },
        disk: qty(n.status?.capacity?.['ephemeral-storage'], memBytes),
        pods: podCount.get(name) ?? 0,
      }
    })
    .sort((a, b) => a.cloud.localeCompare(b.cloud) || a.name.localeCompare(b.name))

  const pg = workloads.find(w => w.kind === 'StatefulSet' && (w.service === 'postgres' || /postgres/.test(w.name)))
  const pgVolume = pg ? storage.find(v => v.workload === pg.name) : undefined
  // Once switched, the managed server; the pod stays among the workloads until it is removed.
  const database: FlagshipDatabase | null = opts.managedDb
    ? {
        workload: opts.managedDb.host,
        engine: 'PostgreSQL (Azure flexible server)',
        imageTag: opts.managedDb.version,
        ready: opts.managedDb.up ? 1 : 0,
        desired: 1,
        node: null,
        dataPath: null,
        volume: null,
      }
    : pg
    ? {
        workload: pg.name,
        engine: 'PostgreSQL (self-hosted)',
        imageTag: pg.imageTag,
        ready: pg.ready,
        desired: pg.desired,
        node: pg.pods[0]?.node ?? pgVolume?.node ?? null,
        dataPath: pgVolume?.kind === 'hostPath' ? pgVolume.path : null,
        volume: pgVolume?.kind === 'pvc' ? pgVolume.name : null,
      }
    : null

  return {
    at: at.toISOString(),
    namespace: opts.namespace,
    edgeNamespace: opts.edgeNamespace,
    workloads,
    storage,
    certificates,
    nodes,
    database,
    secrets: { provider: 'Azure Key Vault', vault: opts.vault || 'jeffi-prod-kv' },
    metrics: raw.podMetrics !== null,
  }
}

export interface ManagedDb {
  host: string
  /** server_version, as the server reports it. */
  version: string | null
  up: boolean
}

/** The managed server as the services reach it: whether it answers, and its version. */
async function managedDbState(host: string): Promise<ManagedDb> {
  try {
    const { controlPlanePool } = await import('@/lib/tenant-registry')
    const { rows } = await controlPlanePool().query<{ v: string }>("SELECT current_setting('server_version') AS v")
    return { host, version: rows[0]?.v ?? null, up: true }
  } catch {
    return { host, version: null, up: false }
  }
}

async function load(): Promise<FlagshipInfra> {
  const k8s = await import('@/lib/k8s/client')
  const ns = flagshipNamespace()
  const edge = flagshipEdgeNamespace()
  const items = (r: any) => (Array.isArray(r?.items) ? r.items : [])
  const dbHost = managedDbHost()
  const [deployments, statefulSets, pods, pvcs, certs, edgeCerts, nodes, podMetrics, nodeMetrics, managedDb] = await Promise.all([
    k8s.list<any>('Deployment', ns),
    // RBAC for statefulsets ships with this feature; until it is applied the page still shows everything else.
    k8s.list<any>('StatefulSet', ns).catch(() => [] as any[]),
    k8s.list<any>('Pod', ns),
    k8s.list<any>('PersistentVolumeClaim', ns),
    k8s.list<any>('Certificate', ns).catch(() => [] as any[]),
    edge === ns ? Promise.resolve([] as any[]) : k8s.list<any>('Certificate', edge).catch(() => [] as any[]),
    k8s.list<any>('Node'),
    clusterGet(`/apis/metrics.k8s.io/v1beta1/namespaces/${encodeURIComponent(ns)}/pods`).then(items, () => null),
    clusterGet('/apis/metrics.k8s.io/v1beta1/nodes').then(items, () => null),
    dbHost ? managedDbState(dbHost) : undefined,
  ])
  return summarizeFlagship(
    { deployments, statefulSets, pods, pvcs, certs: [...certs, ...edgeCerts], nodes, podMetrics, nodeMetrics },
    { namespace: ns, edgeNamespace: edge, vmSize: process.env.AZURE_CORE_VM_SIZE?.trim() || undefined, vault: process.env.AZ_KEY_VAULT?.trim() || undefined, managedDb }
  )
}

/** The flagship's live infrastructure; null outside the cluster or (logged once) when it can't be read. Never throws. */
export async function loadFlagshipInfra(): Promise<FlagshipInfra | null> {
  const { inCluster } = await import('@/lib/k8s/client')
  if (!inCluster()) return null
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value
  let timer: ReturnType<typeof setTimeout> | undefined
  inflight ??= Promise.race([
    load(),
    new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS} ms`)), TIMEOUT_MS))),
  ])
    .finally(() => clearTimeout(timer))
    .then(
      v => {
        warned = false
        return v
      },
      e => {
        if (!warned) console.error('[flagship] cluster unreadable:', (e as Error)?.message)
        warned = true
        return null
      }
    )
    .then(v => {
      cache = { at: Date.now(), value: v }
      inflight = null
      return v
    })
  return inflight
}

/** Tests only. */
export function resetFlagshipCache() {
  cache = null
  inflight = null
  warned = false
}
