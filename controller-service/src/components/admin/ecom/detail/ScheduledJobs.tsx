import { ChevronRight } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import type { StoreCronJobView } from '@controller/lib/cron/store-jobs'
import { Section } from '../EcomUI'
import { camel, dateTimeIN } from '../cells'

const RUN_STATUS: StatusMap = {
  ok: { label: 'OK', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  skipped: { label: 'Skipped', tone: 'amber' },
  never: { label: 'Not run', tone: 'muted' },
}

const EVERY: Record<string, string> = { min: 'everyMin', h: 'everyHour', days: 'everyDay' }
const WORDED: Record<string, string> = { daily: 'daily', 'hourly (sends at the hour set in Site Controls)': 'hourlyBriefing' }

// The job list's interval texts come from lib/cron in English. i18n-keys: controller.console.tenantDetail.cron.interval.*
function intervalIn(t: Translate, v: string) {
  const m = /^every (\d+) (min|h|days)$/.exec(v)
  if (m) return t(`tenantDetail.cron.interval.${EVERY[m[2]]}`, { n: m[1] })
  return WORDED[v] ? t(`tenantDetail.cron.interval.${WORDED[v]}`) : v
}

/** The jobs the store's plan gets from the platform's cron fan-out, with the store's last result for each. */
export default function ScheduledJobs({ jobs }: { jobs: StoreCronJobView[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const failing = jobs.filter(j => j.last?.status === 'failed').length
  const ok = jobs.filter(j => j.last?.status === 'ok').length
  // i18n-keys: controller.console.tenantDetail.cron.status.*
  const runStatus: StatusMap = Object.fromEntries(Object.entries(RUN_STATUS).map(([k, v]) => [k, { ...v, label: t(`tenantDetail.cron.status.${k}`) }]))
  // i18n-keys: controller.console.tenantDetail.cron.name.*
  const nameOf = (j: StoreCronJobView) => (t.has(`tenantDetail.cron.name.${camel(j.id)}`) ? t(`tenantDetail.cron.name.${camel(j.id)}`) : j.name)
  return (
    <Section
      title={t('tenantDetail.cron.title')}
      action={
        <span className="text-xs text-foreground-muted">
          {t('tenantDetail.cron.count', { count: jobs.length })}
          {failing > 0 && <span className="text-red-600 dark:text-red-400"> {t('tenantDetail.cron.failing', { count: failing })}</span>}
        </span>
      }
    >
      {jobs.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('tenantDetail.cron.none')}</p>
      ) : (
        // Collapsed unless something is failing.
        <details open={failing > 0} className="group">
          <summary className="flex items-center gap-2 cursor-pointer list-none text-sm text-foreground max-md:min-h-control [&::-webkit-details-marker]:hidden">
            <ChevronRight className="w-4 h-4 shrink-0 text-foreground-muted transition-transform group-open:rotate-90" aria-hidden />
            <span>{t('tenantDetail.cron.ok', { count: ok })}</span>
            {failing > 0 && <span className="text-red-600 dark:text-red-400">{t('tenantDetail.cron.failing', { count: failing })}</span>}
            {jobs.length - ok - failing > 0 && <span className="text-foreground-muted">{t('tenantDetail.cron.notRunOrSkipped', { count: jobs.length - ok - failing })}</span>}
          </summary>
        <ul className="divide-y divide-border-default mt-2 min-w-0">
          {jobs.map(j => (
            <li key={j.id} className="py-2 min-w-0">
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <p className="text-sm text-foreground truncate" title={nameOf(j)}>{nameOf(j)}</p>
                  <p className="text-[11px] text-foreground-muted truncate" title={intervalIn(t, j.interval)}>{intervalIn(t, j.interval)}</p>
                </div>
                <div className="flex flex-col items-end gap-0.5 shrink-0">
                  <StatusBadge status={j.last?.status ?? 'never'} map={runStatus} />
                  {j.last?.at && <span className="text-[11px] tabular-nums text-foreground-muted">{dateTimeIN(j.last.at, locale)}</span>}
                </div>
              </div>
              {j.last?.detail && j.last.status !== 'ok' && <p className="mt-1 text-[11px] text-foreground-muted break-words">{j.last.detail}</p>}
            </li>
          ))}
        </ul>
        </details>
      )}
    </Section>
  )
}
