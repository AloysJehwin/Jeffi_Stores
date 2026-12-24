import { getTranslations } from 'next-intl/server'
import { LOCALE_INFO } from '@jeffi/i18n'
import { Card } from '@/components/admin/kit/layout'
import { Badge } from '@/components/admin/kit/core'
import { codeLabel } from '@/lib/i18n/code-label'
import { translationOverview, type TranslationOverview } from '@/lib/i18n/content/settings'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'

// i18n-keys: admin.core.languages.names.*
/** Store-wide translation status: what is done, in progress or failed, per language and per kind of content. */
export default async function TranslationStatusCard() {
  const t = await getTranslations('admin.core')
  const te = await getTranslations('admin.content.backfill')
  const f = await getStoreFormatters()
  let overview: TranslationOverview | null = null
  try {
    overview = await translationOverview()
  } catch {
    overview = null
  }
  if (!overview) return <Card title={t('languages.content.status.title')}><p className="text-sm text-foreground-muted">{t('languages.content.status.unavailable')}</p></Card>

  const { summary, locales, entities } = overview
  if (!locales.length) return <Card title={t('languages.content.status.title')}><p className="text-sm text-foreground-muted">{t('languages.content.status.noTargets')}</p></Card>

  const n = (v: number) => f.number(v)
  const th = 'px-2 py-1.5 text-right text-xs font-medium text-foreground-secondary'
  const td = 'px-2 py-1.5 text-right text-sm tabular-nums text-foreground'
  return (
    <Card
      title={t('languages.content.status.title')}
      hint={t('languages.content.status.hint', { language: t(`languages.names.${overview.source}`) })}
      action={summary.paused ? <Badge tone="amber">{t('languages.content.status.paused')}</Badge> : undefined}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            [t('languages.content.status.ready'), summary.ready],
            [t('languages.content.status.pending'), summary.pending],
            [t('languages.content.status.failed'), summary.failed],
          ].map(([label, value]) => (
            <div key={label as string} className="min-w-0">
              <div className="text-xs text-foreground-muted">{label}</div>
              <div className="text-sm font-medium tabular-nums text-foreground">{n(value as number)}</div>
            </div>
          ))}
          <div className="min-w-0">
            <div className="text-xs text-foreground-muted">{t('languages.content.status.month')}</div>
            <div className="text-sm font-medium tabular-nums text-foreground">{f.money(summary.monthInr, { currency: 'INR' })}</div>
          </div>
        </div>

        <div className="md:overflow-x-auto">
          <table className="table-stack w-full md:min-w-[420px]">
            <thead>
              <tr className="border-b border-border-default">
                <th className="px-2 py-1.5 text-left text-xs font-medium text-foreground-secondary">{t('languages.content.status.language')}</th>
                <th className={th}>{t('languages.content.status.ready')}</th>
                <th className={th}>{t('languages.content.status.pending')}</th>
                <th className={th}>{t('languages.content.status.failed')}</th>
                <th className={th}>{t('languages.content.status.stale')}</th>
                <th className={th}>{t('languages.content.status.human')}</th>
              </tr>
            </thead>
            <tbody>
              {locales.map(l => (
                <tr key={l.locale} className="border-b border-border-default last:border-0">
                  <td className="px-2 py-1.5 text-sm font-medium text-foreground md:font-normal">
                    <span lang={l.locale} className="font-medium">{LOCALE_INFO[l.locale].label}</span>
                    {t(`languages.names.${l.locale}`) !== LOCALE_INFO[l.locale].label && <span className="ml-2 text-xs text-foreground-muted">{t(`languages.names.${l.locale}`)}</span>}
                  </td>
                  <td data-label={t('languages.content.status.ready')} className={td}>{n(l.ready)}</td>
                  <td data-label={t('languages.content.status.pending')} className={td}>{n(l.pending)}</td>
                  <td data-label={t('languages.content.status.failed')} className={td}>{n(l.failed)}</td>
                  <td data-label={t('languages.content.status.stale')} className={td}>{n(l.stale)}</td>
                  <td data-label={t('languages.content.status.human')} className={td}>{n(l.human)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="space-y-1 text-sm">
          {entities.map(e => (
            <li key={e.entity} className="flex flex-wrap justify-between gap-2">
              <span className="text-foreground">{codeLabel(te, 'entities', e.entity)}</span>
              <span className="text-foreground-muted">
                {t('languages.content.status.entityRow', { ready: n(e.ready), pending: n(e.pending), failed: n(e.failed) })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}
