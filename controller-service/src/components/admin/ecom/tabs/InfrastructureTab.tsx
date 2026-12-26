import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import type { TenantDetailData, InfraDetail } from '@controller/lib/ecom/detail'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { Field, FieldGrid, Section, Mono, StatusPill, NOT_PROVISIONED } from '../EcomUI'
import { bytes } from '../cells'
import { ServersTable } from '../detail/FleetTables'
import CostBreakdown from '../detail/CostBreakdown'
import Copyable from '../detail/Copyable'
import DnsResyncButton from '../detail/DnsResyncButton'
import { instanceStateLabel, isDeployed, notDeployedNote } from '../detail/labels'
import K8sWorkloadSection from './K8sWorkloadSection'
import FlagshipInfrastructure from '../detail/FlagshipInfrastructure'
import { dateIn, dateTimeIn, known } from './tabs-text'
import Ltr from '@/components/ui/Ltr'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// i18n-keys: controller.console.tenantTabs.infrastructure.dbMode.*
// i18n-keys: controller.console.tenantTabs.infrastructure.migrationStatus.*

const SCHEMA: StatusMap = { behind: { label: 'Behind', tone: 'amber' }, current: { label: 'Current', tone: 'green' } }

/**
 * The store's infrastructure: servers, workloads, database, storage, what it costs, DNS, schema and domains.
 * Body of the Instance page and of the Store page's Infrastructure tab.
 */
export default function InfrastructureTab({ d, infra }: { d: TenantDetailData; infra: InfraDetail }) {
  const tr = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const { t, job, fleet, fleetKnown, row } = d
  const { domains, migrations, currentSha, spec } = infra
  const latest = migrations[0] ?? null
  const behind = !!(currentSha && latest && latest.git_sha !== currentSha)
  const res = (job?.created_resources as Record<string, unknown>) || {}
  const hosts: string[] = Array.isArray(res.dnsHosts) ? (res.dnsHosts as string[]) : []
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  const servers = fleet?.servers ?? []
  const migrationStatus = (s: string) => known(tr, 'tenantTabs.infrastructure.migrationStatus', s) ?? s

  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      {infra.isFlagship ? (
        <FlagshipInfrastructure d={d} infra={infra} />
      ) : (
        <>
      <Section title={tr('tenantTabs.infrastructure.servers')}>
        {!fleetKnown ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.infrastructure.fleetUnknown')}</p>
        ) : fleet?.placement === 'pool' && servers.length === 0 ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.infrastructure.sharedPool')}</p>
        ) : !isDeployed(t) && servers.length === 0 ? (
          <p className="text-sm text-foreground-muted">{notDeployedNote(t, job, d.spec, tr)}</p>
        ) : (
          <ServersTable servers={servers} />
        )}
        <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label={res.computeMode === 'k8s' ? tr('tenantTabs.infrastructure.ingressIp') : tr('tenantTabs.infrastructure.ec2Target')} value={t.ec2_target ? <Copyable value={t.ec2_target} /> : tr('tenantTabs.infrastructure.notAssigned')} />
          <Field label={tr('tenantTabs.infrastructure.instanceIdInfra')} value={t.ec2_instance_id ? <Copyable value={t.ec2_instance_id} /> : '—'} />
          <Field label={tr('tenantTabs.infrastructure.instanceState')} value={instanceStateLabel(t, job, tr)} />
        </dl>
      </Section>

      <K8sWorkloadSection d={d} infra={infra} pendingPlan={str(res.k8sPendingPlan)} planError={str(res.k8sPlanError)} />

      <WidgetArea area="console.tenant.infrastructure.resources" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 max-md:gap-4">
        <Section key="database" title={tr('tenantTabs.infrastructure.database')}>
          <FieldGrid>
            <Field label={tr('tenantTabs.infrastructure.mode')} value={spec ? known(tr, 'tenantTabs.infrastructure.dbMode', spec.db.mode) : '—'} />
            <Field
              label={tr('tenantTabs.infrastructure.size')}
              value={spec ? [spec.db.class, spec.db.multiAz ? 'Multi-AZ' : null, `${spec.db.storageGb} GB`].filter(Boolean).join(' · ') : '—'}
            />
            <Field label={tr('tenantTabs.infrastructure.backups')} value={!spec ? '—' : spec.db.mode === 'node' ? tr('tenantTabs.infrastructure.diskSnapshots', { gb: String(spec.db.storageGb) }) : tr('tenantTabs.infrastructure.rdsBackups')} />
            {fleet?.postgresReady != null && <Field label={tr('tenantTabs.infrastructure.postgresPod')} value={fleet.postgresReady ? tr('tenantTabs.infrastructure.ready') : <span className="text-red-600 dark:text-red-400">{tr('tenantTabs.infrastructure.notReady')}</span>} />}
            <Field wide label={tr('tenantTabs.infrastructure.endpoint')} value={t.rds_endpoint ? <Copyable value={t.rds_endpoint} /> : t.shared_db_host ? <Copyable value={t.shared_db_host} /> : NOT_PROVISIONED} />
            <Field label={tr('tenantTabs.infrastructure.database')} value={t.rds_db} />
            <Field label={tr('tenantTabs.infrastructure.port')} value={t.rds_port} />
            <Field label={tr('tenantTabs.infrastructure.auth')} value={t.iam_auth ? tr('tenantTabs.infrastructure.iamAuth') : tr('tenantTabs.infrastructure.password')} />
            <Field label={tr('tenantTabs.infrastructure.user')} value={t.rds_user ? <Mono>{t.rds_user}</Mono> : '—'} />
            <Field label={tr('tenantTabs.infrastructure.instanceId')} value={str(res.dbInstanceId) ? <Copyable value={str(res.dbInstanceId)} /> : '—'} />
            <Field label={tr('tenantTabs.infrastructure.paramGroup')} value={str(res.paramGroup) ? <Mono>{str(res.paramGroup)}</Mono> : '—'} />
            <Field label={tr('tenantTabs.infrastructure.region')} value={t.region} />
          </FieldGrid>
        </Section>

        <Section key="storage" title={tr('tenantTabs.infrastructure.storage')}>
          <FieldGrid>
            <Field wide label={tr('tenantTabs.infrastructure.s3Bucket')} value={t.s3_bucket ? <Copyable value={t.s3_bucket} /> : NOT_PROVISIONED} />
            <Field label={tr('tenantTabs.infrastructure.used')} value={<span className="tabular-nums">{bytes(row?.s3_usage_bytes)}</span>} />
            <Field label={tr('tenantTabs.infrastructure.allowance')} value={spec?.storage?.s3Gb ? `${spec.storage.s3Gb} GB` : '—'} />
            <Field wide label="CloudFront" value={t.cloudfront_id ? <Copyable value={t.cloudfront_id} /> : '—'} />
            <Field label={tr('tenantTabs.infrastructure.plan')} value={<span className="capitalize">{t.plan || '—'}</span>} />
            <Field label={tr('tenantTabs.infrastructure.created')} value={dateIn(f, t.created_at)} />
          </FieldGrid>
        </Section>
      </WidgetArea>

      <WidgetArea area="console.tenant.infrastructure.cost" kind="blocks" cols={1}>
        <CostBreakdown key="cost_breakdown" infra={infra} />
      </WidgetArea>
        </>
      )}

      <Section title="DNS" action={<DnsResyncButton tenantId={t.id} disabled={t.status !== 'active' || t.kind === 'flagship'} />}>
        <p className="text-xs text-foreground-muted mb-3">{tr('tenantTabs.infrastructure.dnsNote')}{t.kind === 'flagship' && ` ${tr('tenantTabs.infrastructure.pipelineReason')}`}</p>
        {hosts.length === 0 ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.infrastructure.noDns')}</p>
        ) : (
          <ul className="space-y-1.5">
            {hosts.map(host => (
              <li key={host} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm min-w-0">
                <span dir="ltr" className="min-w-0 font-mono text-xs text-foreground break-all">{host}</span>
                <span className="min-w-0 text-xs text-foreground-muted break-all">→ {t.ec2_target || tr('tenantTabs.infrastructure.pool')}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title={tr('tenantTabs.infrastructure.schemaVersion')}
        action={latest && <StatusBadge status={behind ? 'behind' : 'current'} map={SCHEMA} label={tr(`tenantTabs.infrastructure.schema.${behind ? 'behind' : 'current'}`)} />}
      >
        {migrations.length === 0 ? (
          <p className="text-sm text-foreground-muted">
            {tr('tenantTabs.infrastructure.noMigration')}
          </p>
        ) : (
          <>
            <FieldGrid>
              <Field label={tr('tenantTabs.infrastructure.storeIsOn')} value={<Mono>{latest!.git_sha.slice(0, 10)}</Mono>} />
              <Field label={tr('tenantTabs.infrastructure.platformIsOn')} value={currentSha ? <Mono>{currentSha.slice(0, 10)}</Mono> : '—'} />
              <Field label={tr('tenantTabs.infrastructure.lastRun')} value={dateTimeIn(f, latest!.ran_at)} />
              <Field
                label={tr('tenantTabs.infrastructure.result')}
                value={latest!.status === 'success' ? <span className="text-green-600 dark:text-green-400">{tr('tenantTabs.infrastructure.migrationStatus.success')}</span> : <span className="text-red-600 dark:text-red-400">{migrationStatus(latest!.status)}</span>}
              />
            </FieldGrid>
            {latest!.error && <p className="mt-3 text-xs text-red-600 dark:text-red-400 break-words">{latest!.error}</p>}
            {migrations.length > 1 && (
              <ul className="mt-4 pt-4 border-t border-border-default space-y-1.5">
                {migrations.slice(1).map(m => (
                  <li key={`${m.git_sha}-${m.ran_at}`} className="flex items-center justify-between gap-3 text-xs min-w-0">
                    <Mono>{m.git_sha.slice(0, 10)}</Mono>
                    <span className={`shrink-0 ${m.status === 'success' ? 'text-foreground-muted' : 'text-red-600 dark:text-red-400'}`}>
                      {migrationStatus(m.status)} · {dateIn(f, m.ran_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Section>

      <Section title={tr('tenantTabs.infrastructure.customDomains')}>
        {domains.length === 0 ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.infrastructure.noCustomDomain')}</p>
        ) : (
          <ul className="space-y-3">
            {domains.map(dm => (
              <li key={dm.id} className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <div className="text-sm text-foreground break-all"><Ltr>{dm.domain}</Ltr></div>
                  {dm.status !== 'verified' && dm.verification_token && (
                    <div className="text-xs text-foreground-muted break-all mt-0.5">
                      {tr.rich('tenantTabs.infrastructure.token', { token: dm.verification_token, m: c => <span className="font-mono">{c}</span> })}
                    </div>
                  )}
                  {dm.cert_arn && <div className="text-xs text-foreground-muted break-all mt-0.5">{tr('tenantTabs.infrastructure.cert', { id: dm.cert_arn.split('/').pop() ?? '' })}</div>}
                </div>
                <div className="text-end shrink-0">
                  <StatusPill status={dm.status} />
                  {dm.verified_at && <div className="text-xs text-foreground-muted mt-1">{dateIn(f, dm.verified_at)}</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}
