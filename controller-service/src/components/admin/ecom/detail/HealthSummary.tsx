import { useLocale, useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import type { TenantDetailData } from '@controller/lib/ecom/detail'
import { StatusBadge } from '@/components/admin/kit/status'
import { Field, FieldGrid, Mono, Section } from '../EcomUI'
import { JOB_STATUS, camel, dateTimeIN, statusMapIn } from '../cells'
import { instanceStateLabel, isDeployed } from './labels'

type Tone = 'good' | 'warn' | 'bad'
const BOX: Record<Tone, string> = {
  good: 'border-green-500/40 bg-green-500/5',
  warn: 'border-amber-500/40 bg-amber-500/5',
  bad: 'border-red-500/40 bg-red-500/5',
}
const DOT: Record<Tone, string> = { good: 'bg-green-500', warn: 'bg-amber-500', bad: 'bg-red-500' }

/** Is the store serving, are its pods up, and how did the last provisioning run end. */
export default function HealthSummary({ d }: { d: TenantDetailData }) {
  const { t, job, fleet, fleetKnown, row } = d
  const tr = useTranslations('controller.console')
  const locale = useLocale()
  // i18n-keys: controller.console.tenantDetail.computeStatus.*
  const computeKey = row?.compute_status ? `tenantDetail.computeStatus.${camel(row.compute_status)}` : null
  const serving = t.status === 'active' && !!t.rds_endpoint
  const podsOk = !fleetKnown || (!!fleet?.pods.total && fleet.pods.ready === fleet.pods.total)
  const failed = job?.status === 'failed' || row?.compute_status === 'failed' || fleet?.postgresReady === false
  const tone: Tone = failed || t.status === 'suspended' ? 'bad' : serving && podsOk ? 'good' : 'warn'
  const headline =
    tone === 'good'
      ? tr('tenantDetail.health.servingCustomers')
      : failed
        ? job?.status === 'failed'
          ? tr('tenantDetail.health.provisioningFailedAt', { step: codeLabel(tr, 'provisioningSteps', job.step) })
          : row?.compute_status === 'failed'
            ? tr('tenantDetail.health.computeFailed')
            : tr('tenantDetail.health.dbPodNotReady')
        : serving
          ? tr('tenantDetail.health.someNotReady')
          : isDeployed(t)
            ? tr('tenantDetail.health.notServing')
            : instanceStateLabel(t, job, tr)

  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <div className={`rounded-xl border p-4 sm:p-5 ${BOX[tone]}`}>
        <div className="flex items-center gap-2.5">
          <span className={`w-2.5 h-2.5 shrink-0 rounded-full ${DOT[tone]}`} />
          <span className="font-semibold text-foreground">{headline}</span>
        </div>
      </div>

      <Section title={tr('tenantDetail.health.title')}>
        <FieldGrid>
          <Field label={tr('tenantDetail.health.serving')} value={serving ? tr('tenantDetail.health.yes') : tr('tenantDetail.health.no')} />
          <Field
            label={tr('tenantDetail.health.pods')}
            value={
              !fleetKnown ? (
                <span className="text-foreground-muted">{tr('tenantDetail.health.clusterOnly')}</span>
              ) : fleet?.pods.total ? (
                <span className={podsOk ? undefined : 'text-amber-600 dark:text-amber-400'}>
                  {tr('tenantDetail.health.podsReady', { ready: fleet.pods.ready, total: fleet.pods.total })}
                </span>
              ) : (
                tr('tenantDetail.health.noneRunning')
              )
            }
          />
          <Field label={tr('tenantDetail.health.database')} value={t.rds_endpoint ? (fleet?.postgresReady === false ? <span className="text-red-600 dark:text-red-400">{tr('tenantDetail.health.podNotReady')}</span> : tr('tenantDetail.health.provisioned')) : tr('tenantDetail.health.notProvisioned')} />
          <Field label={tr('tenantDetail.health.compute')} value={<span className="capitalize">{computeKey && tr.has(computeKey) ? tr(computeKey) : row?.compute_status ?? '—'}</span>} />
          <Field label={tr('tenantDetail.health.instanceState')} value={instanceStateLabel(t, job, tr)} />
          <Field
            label={tr('tenantDetail.health.lastJob')}
            value={
              job ? (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={job.status} map={statusMapIn(tr, 'jobStatus', JOB_STATUS)} />
                  <Mono>{job.step}</Mono>
                </span>
              ) : (
                '—'
              )
            }
          />
          <Field label={tr('tenantDetail.health.lastChange')} value={job ? dateTimeIN(job.updated_at, locale) : '—'} />
          <Field label={tr('tenantDetail.health.workerTicks')} value={job ? job.attempts : '—'} />
        </FieldGrid>
        {job?.last_error && (
          <pre dir="ltr" className="mt-4 text-xs text-red-700 dark:text-red-400 whitespace-pre-wrap break-all bg-red-500/10 rounded-lg p-3 max-h-48 overflow-y-auto">{job.last_error}</pre>
        )}
      </Section>
    </div>
  )
}
