import { useTranslations } from 'next-intl'
import type { TenantDetailData, InfraDetail } from '@controller/lib/ecom/detail'
import type { FlagshipInfra } from '@controller/lib/infrastructure/flagship'
import { Field, FieldGrid, Section, Mono } from '../EcomUI'
import { bytes, cores } from '../cells'
import { ActualCost } from './CostBreakdown'
// A server component: only components come from the client module FlagshipTables, never plain functions.
import { CertificatesTable, NodesTable, VolumesTable, WorkloadsTable } from './FlagshipTables'

const CLOUD: Record<string, string> = { aws: 'AWS', azure: 'Azure' }
const CONSOLE = 'https://k8s.jeffistores.in'
const sum = (xs: (number | null)[]) => xs.reduce<number>((n, x) => n + (x ?? 0), 0)

function Unknown() {
  const t = useTranslations('controller.console')
  return <p className="text-sm text-foreground-muted">{t('overview.fleetUnknown')}</p>
}

/** Per cloud: its nodes, vCPU and memory, and what runs there. */
function Clouds({ f }: { f: FlagshipInfra }) {
  const t = useTranslations('controller.console')
  const clouds = [...new Set(f.nodes.map(n => n.cloud))]
  return (
    <Section title={t('tenantDetail.flagship.cloudsNodes')}>
      <div className="space-y-4 min-w-0">
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          {clouds.map(c => {
            const mine = f.nodes.filter(n => n.cloud === c)
            const ready = mine.filter(n => n.ready).length
            return (
              <div key={c} className="min-w-0">
                <dt className="text-xs text-foreground-muted">{c === 'unknown' ? t('tenantDetail.flagship.unknownCloud') : CLOUD[c] ?? c}</dt>
                <dd className="mt-0.5">
                  <span className={ready === mine.length ? 'text-foreground' : 'text-amber-600 dark:text-amber-400'}>
                    {t('tenantDetail.flagship.nodesReady', { count: mine.length, ready })}
                  </span>
                  <span className="block text-xs text-foreground-muted tabular-nums">
                    {t('tenantDetail.flagship.cpuMemory', { cpu: cores(sum(mine.map(n => n.cpu.capacity))), memory: bytes(sum(mine.map(n => n.memory.capacity))) })}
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
  const t = useTranslations('controller.console')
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
    <Section title={t('tenantDetail.flagship.workloads')} action={links}>
      <div className="space-y-4 min-w-0">
        <FieldGrid>
          <Field label={t('tenantDetail.flagship.namespace')} value={<Mono>{f.namespace}</Mono>} />
          <Field label={t('tenantDetail.flagship.running')} value={t('tenantDetail.flagship.runningValue', { live: live.filter(w => w.ready >= w.desired).length, total: live.length, podsReady, podsTotal })} />
          <Field label={t('tenantDetail.flagship.requested')} value={<span className="tabular-nums">{t('tenantDetail.flagship.cpuAndMemory', { cpu: cores(cpuReq), memory: bytes(memReq) })}</span>} />
          <Field label={t('tenantDetail.flagship.usingNow')} value={f.metrics ? <span className="tabular-nums">{t('tenantDetail.flagship.cpuAndMemory', { cpu: cores(sum(f.workloads.map(w => w.cpuUsed))), memory: bytes(sum(f.workloads.map(w => w.memoryUsed))) })}</span> : t('tenantDetail.flagship.metricsUnavailable')} />
        </FieldGrid>
        <WorkloadsTable workloads={f.workloads} />
      </div>
    </Section>
  )
}

function Database({ f }: { f: FlagshipInfra }) {
  const t = useTranslations('controller.console')
  const db = f.database
  return (
    <Section title={t('tenantDetail.flagship.database')}>
      {!db ? (
        <p className="text-sm text-foreground-muted">{t('tenantDetail.flagship.noPostgres')}</p>
      ) : (
        <FieldGrid>
          <Field label={t('tenantDetail.flagship.engine')} value={db.engine} />
          <Field label={t('tenantDetail.flagship.state')} value={db.ready >= db.desired && db.desired > 0 ? <span className="text-green-600 dark:text-green-400">{t('tenantDetail.flagship.ready', { ready: db.ready, desired: db.desired })}</span> : <span className="text-red-600 dark:text-red-400">{t('tenantDetail.flagship.notReady', { ready: db.ready, desired: db.desired })}</span>} />
          <Field label={t('tenantDetail.flagship.workload')} value={<Mono>{db.workload}</Mono>} />
          <Field label={t('tenantDetail.flagship.image')} value={db.imageTag ? <Mono>{db.imageTag}</Mono> : '—'} />
          <Field label={t('tenantDetail.flagship.node')} value={db.node ? <Mono>{db.node}</Mono> : '—'} />
          <Field label={t('tenantDetail.flagship.data')} value={db.dataPath ? <Mono>{db.dataPath}</Mono> : db.volume ? <Mono>{db.volume}</Mono> : '—'} />
        </FieldGrid>
      )}
    </Section>
  )
}

export default function FlagshipInfrastructure({ d, infra }: { d: TenantDetailData; infra: InfraDetail }) {
  const f = infra.flagship
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      {!f ? (
        <Section title={t('tenantDetail.flagship.infrastructure')}>
          <Unknown />
        </Section>
      ) : (
        <>
          <Clouds f={f} />
          <Workloads f={f} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">
            <Database f={f} />
            <Section title={t('tenantDetail.flagship.secretsStore')}>
              <FieldGrid>
                <Field label={t('tenantDetail.flagship.provider')} value={f.secrets.provider} />
                <Field label={t('tenantDetail.flagship.vault')} value={<Mono>{f.secrets.vault}</Mono>} />
              </FieldGrid>
            </Section>
          </div>
          <Section title={t('tenantDetail.flagship.storage')}>
            <VolumesTable volumes={f.storage} />
          </Section>
          <Section title={t('tenantDetail.flagship.certificatesTls')}>
            <CertificatesTable certs={f.certificates} />
          </Section>
        </>
      )}
      <ActualCost cost={d.cost} />
    </div>
  )
}
