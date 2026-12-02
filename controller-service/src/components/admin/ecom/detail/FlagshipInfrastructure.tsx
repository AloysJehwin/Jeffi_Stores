import type { TenantDetailData, InfraDetail } from '@controller/lib/ecom/detail'
import type { FlagshipInfra } from '@controller/lib/infrastructure/flagship'
import { Field, FieldGrid, Section, Mono } from '../EcomUI'
import { FLEET_UNKNOWN, bytes, cores } from '../cells'
import { ActualCost } from './CostBreakdown'
// A server component: only components come from the client module FlagshipTables, never plain functions.
import { CertificatesTable, NodesTable, VolumesTable, WorkloadsTable } from './FlagshipTables'

const CLOUD: Record<string, string> = { aws: 'AWS', azure: 'Azure', unknown: 'Unknown' }
const CONSOLE = 'https://k8s.jeffistores.in'
const sum = (xs: (number | null)[]) => xs.reduce<number>((n, x) => n + (x ?? 0), 0)

function Unknown() {
  return <p className="text-sm text-foreground-muted">{FLEET_UNKNOWN}</p>
}

/** Per cloud: its nodes, vCPU and memory, and what runs there. */
function Clouds({ f }: { f: FlagshipInfra }) {
  const clouds = [...new Set(f.nodes.map(n => n.cloud))]
  return (
    <Section title="Clouds & nodes">
      <div className="space-y-4 min-w-0">
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          {clouds.map(c => {
            const mine = f.nodes.filter(n => n.cloud === c)
            const ready = mine.filter(n => n.ready).length
            return (
              <div key={c} className="min-w-0">
                <dt className="text-xs text-foreground-muted">{CLOUD[c] ?? c}</dt>
                <dd className="mt-0.5">
                  <span className={ready === mine.length ? 'text-foreground' : 'text-amber-600 dark:text-amber-400'}>
                    {mine.length} node{mine.length === 1 ? '' : 's'}, {ready} ready
                  </span>
                  <span className="block text-xs text-foreground-muted tabular-nums">
                    {cores(sum(mine.map(n => n.cpu.capacity)))} vCPU · {bytes(sum(mine.map(n => n.memory.capacity)))} memory
                  </span>
                </dd>
              </div>
            )
          })}
        </dl>
        <NodesTable nodes={f.nodes} />
      </div>
    </Section>
  )
}

function Workloads({ f }: { f: FlagshipInfra }) {
  const live = f.workloads.filter(w => w.desired > 0)
  const podsReady = sum(f.workloads.map(w => w.pods.filter(p => p.ready).length))
  const podsTotal = sum(f.workloads.map(w => w.pods.length))
  const cpuReq = sum(f.workloads.flatMap(w => w.containers.map(c => (c.cpuRequest ?? 0) * Math.max(w.pods.length, 0))))
  const memReq = sum(f.workloads.flatMap(w => w.containers.map(c => (c.memoryRequest ?? 0) * Math.max(w.pods.length, 0))))
  const links = (
    <div className="flex gap-3 text-xs">
      <a className="underline" href={`${CONSOLE}/headlamp/c/main/namespaces/${f.namespace}`} target="_blank" rel="noreferrer">
        Headlamp
      </a>
      <a className="underline" href={`${CONSOLE}/`} target="_blank" rel="noreferrer">
        Coroot
      </a>
    </div>
  )
  return (
    <Section title="Workloads" action={links}>
      <div className="space-y-4 min-w-0">
        <FieldGrid>
          <Field label="Namespace" value={<Mono>{f.namespace}</Mono>} />
          <Field label="Running" value={`${live.filter(w => w.ready >= w.desired).length}/${live.length} workloads · ${podsReady}/${podsTotal} pods ready`} />
          <Field label="Requested" value={<span className="tabular-nums">{cores(cpuReq)} vCPU · {bytes(memReq)}</span>} />
          <Field label="Using now" value={f.metrics ? <span className="tabular-nums">{cores(sum(f.workloads.map(w => w.cpuUsed)))} vCPU · {bytes(sum(f.workloads.map(w => w.memoryUsed)))}</span> : 'Metrics unavailable'} />
        </FieldGrid>
        <WorkloadsTable workloads={f.workloads} />
      </div>
    </Section>
  )
}

function Database({ f }: { f: FlagshipInfra }) {
  const db = f.database
  return (
    <Section title="Database">
      {!db ? (
        <p className="text-sm text-foreground-muted">No Postgres StatefulSet found in the platform namespace.</p>
      ) : (
        <FieldGrid>
          <Field label="Engine" value={db.engine} />
          <Field label="State" value={db.ready >= db.desired && db.desired > 0 ? <span className="text-green-600 dark:text-green-400">Ready ({db.ready}/{db.desired})</span> : <span className="text-red-600 dark:text-red-400">Not ready ({db.ready}/{db.desired})</span>} />
          <Field label="Workload" value={<Mono>{db.workload}</Mono>} />
          <Field label="Image" value={db.imageTag ? <Mono>{db.imageTag}</Mono> : '—'} />
          <Field label="Node" value={db.node ? <Mono>{db.node}</Mono> : '—'} />
          <Field label="Data" value={db.dataPath ? <Mono>{db.dataPath}</Mono> : db.volume ? <Mono>{db.volume}</Mono> : '—'} />
        </FieldGrid>
      )}
    </Section>
  )
}

export default function FlagshipInfrastructure({ d, infra }: { d: TenantDetailData; infra: InfraDetail }) {
  const f = infra.flagship
  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      {!f ? (
        <Section title="Infrastructure">
          <Unknown />
        </Section>
      ) : (
        <>
          <Clouds f={f} />
          <Workloads f={f} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
            <Database f={f} />
            <Section title="Secrets store">
              <FieldGrid>
                <Field label="Provider" value={f.secrets.provider} />
                <Field label="Vault" value={<Mono>{f.secrets.vault}</Mono>} />
              </FieldGrid>
            </Section>
          </div>
          <Section title="Storage">
            <VolumesTable volumes={f.storage} />
          </Section>
          <Section title="Certificates (TLS)">
            <CertificatesTable certs={f.certificates} />
          </Section>
        </>
      )}
      <ActualCost cost={d.cost} />
    </div>
  )
}
