import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatDate, formatNumber } from '@jeffi/i18n'
import { getBirthdayProgramStats, type BirthdayProgramStats } from '@/lib/campaigns/birthday-stats'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { ap } from '@/lib/shared/admin-path'
import { queryMany } from '@/lib/shared/db'
import ProgramSection from './ProgramSection'
import { Stat } from './ProgramStat'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const NO_STATS: BirthdayProgramStats = { customers: 0, withBirthday: 0, next30Days: 0, upcoming: [] }

// Campaign names as the Campaigns screens list them.
// i18n-keys: admin.customers.programs.birthday.does.*
const CAMPAIGNS = [
  { kind: 'birthday', name: 'Birthday' },
  { kind: 'birthday_collect', name: 'Birthday Collection' },
]

// A calendar date, so it is read and written in UTC.
function formatDay(value: string, locale: string): string {
  return formatDate(`${value}T00:00:00Z`, locale, { day: 'numeric', month: 'short' }, 'UTC')
}

export default async function BirthdayProgram({ host }: { host: string }) {
  const t = await getTranslations('admin.customers')
  const locale = await getLocale()
  const [flags, stats, campaigns] = await Promise.all([
    getFeatureFlags(),
    getBirthdayProgramStats().catch(() => NO_STATS),
    queryMany<{ kind: string; enabled: boolean }>(`SELECT kind, enabled FROM campaigns WHERE kind = ANY($1::text[])`, [
      CAMPAIGNS.map(c => c.kind),
    ]).catch(() => []),
  ])
  const enabledByKind = new Map(campaigns.map(c => [c.kind, c.enabled]))
  const number = (value: number) => formatNumber(value)
  const coverage = stats.customers > 0 ? Math.round((stats.withBirthday / stats.customers) * 100) : 0

  return (
    <ProgramSection
      title={t('programs.tabs.birthday')}
      description={t('programs.birthday.description')}
      on={flags.birthdayEnabled}
      offNote={t('programs.birthday.offNote')}
      siteControlsHref={ap('/admin/settings/site-controls', host)}
    >
      <WidgetArea area="customer_programs.birthday.kpis" className="grid grid-cols-2 lg:grid-cols-3 gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1" outside>
        <Stat
          label={t('programs.birthday.onFile')}
          value={number(stats.withBirthday)}
          hint={t('programs.birthday.coverage', { percent: String(coverage), count: stats.customers, n: number(stats.customers) })}
        />
        <Stat label={t('programs.birthday.next30Days')} value={number(stats.next30Days)} />
        <Stat label={t('programs.birthday.toCollect')} value={number(stats.customers - stats.withBirthday)} />
      </WidgetArea>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 min-w-0">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('programs.birthday.campaigns')}</h3>
          <ul className="space-y-3">
            {CAMPAIGNS.map(campaign => {
              const enabled = enabledByKind.get(campaign.kind) ?? false
              return (
                <li key={campaign.kind} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={ap(`/admin/campaigns/${campaign.kind}`, host)}
                      className="text-sm font-medium text-foreground hover:text-accent-600"
                    >
                      {campaign.name}
                    </Link>
                    <p className="text-xs text-foreground-muted">{t(`programs.birthday.does.${campaign.kind}`)}</p>
                  </div>
                  <span
                    className={`shrink-0 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      enabled
                        ? 'bg-green-500/10 text-green-700 dark:text-green-400'
                        : 'bg-surface-secondary text-foreground-secondary'
                    }`}
                  >
                    {enabled ? t('programs.on') : t('programs.off')}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 min-w-0">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('programs.birthday.comingUp')}</h3>
          {stats.upcoming.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t('programs.birthday.none')}</p>
          ) : (
            <ul className="divide-y divide-border-default">
              {stats.upcoming.map(person => (
                <li key={person.userId} className="flex items-center justify-between gap-3 py-2">
                  <Link
                    href={ap(`/admin/customers/${person.userId}/view`, host)}
                    className="min-w-0 truncate text-sm font-medium text-foreground hover:text-accent-600"
                    title={person.name}
                  >
                    {person.name}
                  </Link>
                  <span className="shrink-0 text-sm text-foreground-secondary">{formatDay(person.nextBirthday, locale)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ProgramSection>
  )
}
