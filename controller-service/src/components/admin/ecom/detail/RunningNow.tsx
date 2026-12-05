import { useTranslations } from 'next-intl'
import type { TenantDetailData } from '@controller/lib/ecom/detail'
import { Section } from '../EcomUI'
import { PlacementCell, RunningCell, ServersCell } from '../cells'
import { isDeployed, notDeployedNote } from './labels'

/** What the store runs right now: placement, servers, pods and each Deployment. */
export default function RunningNow({ d }: { d: TenantDetailData }) {
  const { fleet, fleetKnown, serversRunning } = d
  const t = useTranslations('controller.console')
  return (
    <Section title={t('tenantDetail.running.title')}>
      {!fleetKnown ? (
        <p className="text-sm text-foreground-muted">{t('overview.fleetUnknown')}</p>
      ) : !fleet && !isDeployed(d.t) ? (
        <p className="text-sm text-foreground-muted">{notDeployedNote(d.t, d.job, d.spec, t)}</p>
      ) : (
        <div className="space-y-4 min-w-0">
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('tenantDetail.running.now')}</dt>
              <dd className="mt-0.5">
                <RunningCell fleet={fleet} known={fleetKnown} servers={serversRunning} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('tenantDetail.running.placement')}</dt>
              <dd className="mt-0.5">
                <PlacementCell fleet={fleet} known={fleetKnown} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('tenantDetail.running.servers')}</dt>
              <dd className="mt-0.5 break-words">
                <ServersCell fleet={fleet} known={fleetKnown} />
              </dd>
            </div>
          </dl>
          <Deployments d={d} />
        </div>
      )}
    </Section>
  )
}

/** Each Deployment's ready/desired replicas, plus the on-node Postgres. */
export function Deployments({ d }: { d: TenantDetailData }) {
  const t = useTranslations('controller.console')
  const deps = d.fleet?.deployments ?? []
  if (!deps.length) return <p className="text-sm text-foreground-muted">{t('tenantDetail.running.noWorkloads')}</p>
  return (
    <ul className="divide-y divide-border-default rounded-lg border border-border-default">
      {deps.map(x => {
        const ok = x.desired > 0 && x.ready >= x.desired
        return (
          <li key={x.name} className="flex items-center justify-between gap-3 px-3 py-2 text-sm min-w-0">
            <span className="font-mono text-xs text-foreground break-all min-w-0">{x.name}</span>
            <span className={`shrink-0 tabular-nums text-xs ${ok ? 'text-green-600 dark:text-green-400' : x.desired === 0 ? 'text-foreground-muted' : 'text-amber-600 dark:text-amber-400'}`}>
              {x.desired === 0 ? t('tenantDetail.running.scaledToZero') : t('tenantDetail.running.replicasReady', { ready: x.ready, desired: x.desired })}
            </span>
          </li>
        )
      })}
      {d.fleet?.postgresReady != null && (
        <li className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="text-xs text-foreground">{t('tenantDetail.running.postgres')}</span>
          <span className={`shrink-0 text-xs ${d.fleet.postgresReady ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{d.fleet.postgresReady ? t('tenantDetail.running.ready') : t('tenantDetail.running.notReady')}</span>
        </li>
      )}
    </ul>
  )
}
