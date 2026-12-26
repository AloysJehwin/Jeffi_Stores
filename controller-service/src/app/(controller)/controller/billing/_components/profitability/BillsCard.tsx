import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { DashCard } from '@/components/admin/dashboard'
import { Badge } from '@/components/admin/kit/core'
import type { Period } from '@/lib/overview/period'
import type { ManualBillRow } from '@controller/lib/costs/manual'
import type { BillSource } from '@controller/lib/costs/sources'
import { BILL_GAPS, SPEND_GROUPS, billerLabel, type SpendGroup, type StoreOption } from '@controller/lib/overviews/profitability'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import BillsActions, { DeleteBillButton } from './BillsActions'
import { spendGroupText } from './groups'
import { inr } from './palette'

const th = 'pb-2 pe-3 last:pe-0 text-start text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 pe-3 last:pe-0 text-sm text-foreground'

const when = (f: Formatters, iso: string | null) => (iso ? f.date(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–')

function SourceStatus({ s }: { s: BillSource }) {
  const t = useTranslations('controller.console')
  if (!s.configured) return <Badge tone="muted">{t('profitability.bills.notSetUp')}</Badge>
  if (s.podOnly) return <Badge tone="blue">{t('profitability.bills.productionOnly')}</Badge>
  if (s.sync?.last_error) return <Badge tone="red">{t('profitability.bills.syncFailed')}</Badge>
  if (s.sync?.last_ok_at) return <Badge tone="green">{t('profitability.bills.connected')}</Badge>
  return <Badge tone="blue">{t('profitability.bills.notSynced')}</Badge>
}

const billCategory = (t: Translate, category: string) => {
  if (category === 'credits') return t('profitability.bills.credit')
  return (SPEND_GROUPS as readonly string[]).includes(category) ? spendGroupText(t, category as SpendGroup) : category
}

/** One bill source: what it covers, whether it is set up, its last sync, and what setting it up takes. */
export function SourceTile({ s }: { s: BillSource }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  return (
    <li data-list-card="" className="min-w-0 rounded-xl bg-surface-secondary p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{s.label}</p>
        <SourceStatus s={s} />
      </div>
      <p className="mt-1 text-xs text-foreground-muted">{s.covers}</p>
      {s.configured && s.podOnly ? (
        <p className="mt-2 text-xs text-foreground">
          {t('profitability.bills.podIdentity')}
        </p>
      ) : s.configured ? (
        <>
          {s.sync?.last_ok_at && (
            <p className="mt-2 text-xs text-foreground">
              {t('profitability.bills.synced', { when: when(f, s.sync.last_ok_at), rows: String(s.sync.rows), amount: inr(s.sync.amount_inr), from: s.sync.range_from ?? '', to: s.sync.range_to ?? '' })}
            </p>
          )}
          {s.sync?.last_error && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">
              {when(f, s.sync.last_run_at)}: {s.sync.last_error}
            </p>
          )}
          {s.calls && (
            <p className={`mt-2 text-xs ${s.calls.today >= s.calls.limit ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-foreground'}`}>
              {t(s.calls.today >= s.calls.limit ? 'profitability.bills.callsUsedUp' : 'profitability.bills.calls', { today: s.calls.today, limit: s.calls.limit })}
            </p>
          )}
          {s.notes.length > 0 && <p className="mt-2 text-[11px] text-foreground-muted">{s.notes.join(' ')}</p>}
        </>
      ) : (
        <div className="mt-2 space-y-1 text-xs text-foreground">
          {s.missing.length > 0 && (
            <p>
              <span className="font-medium">{t('profitability.bills.needs')} </span>
              <code dir="ltr" className="[overflow-wrap:anywhere]">{s.missing.join(', ')}</code>
            </p>
          )}
          {s.setup.map(x => (
            <p key={x} className="[overflow-wrap:anywhere]">
              {x}
            </p>
          ))}
        </div>
      )}
    </li>
  )
}

/** The real bills behind the page: each source's state, bills entered by hand, and what still can't be pulled. */
export function BillsCard({
  sources,
  bills,
  period,
  stores,
  tenant,
}: {
  sources: BillSource[]
  bills: ManualBillRow[]
  period: Period
  stores: StoreOption[]
  tenant: string
}) {
  const t = useTranslations('controller.console')
  const storeName = (id: string | null) => (id ? stores.find(s => s.id === id)?.name ?? t('profitability.bills.removedStore') : t('profitability.bills.wholePlatform'))
  const shown = tenant ? bills.filter(b => b.tenant_id === tenant) : bills
  return (
    <DashCard title={t('profitability.cards.bills')} hint={tenant ? t('profitability.bills.storeHint') : t('profitability.bills.hint')}>
      <BillsActions period={period} stores={stores} tenant={tenant} />
      <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {sources.map(s => (
          <SourceTile key={s.source} s={s} />
        ))}
      </ul>

      <h4 className="mt-5 mb-1 text-xs font-semibold text-foreground">{tenant ? t('profitability.bills.enteredForStore') : t('profitability.bills.entered')}</h4>
      {shown.length === 0 ? (
        <p className="py-3 text-xs text-foreground-muted">{t('profitability.bills.empty')}</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className={th}>{t('profitability.bills.provider')}</th>
                <th className={th}>{t('profitability.bills.for')}</th>
                <th className={th}>{t('profitability.bills.period')}</th>
                <th className={th}>{t('profitability.bills.store')}</th>
                <th className={`${th} text-end`}>{t('profitability.bills.amount')}</th>
                <th className={th}>{t('profitability.bills.by')}</th>
                <th className={`${th} w-10`}>
                  <span className="sr-only">{t('profitability.bills.delete')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {shown.map(b => (
                <tr key={b.id}>
                  <td className={td}>
                    <span className="block font-medium">{billerLabel(b.provider)}</span>
                    <span className="block text-[11px] text-foreground-muted">{[b.service, b.ref && `#${b.ref}`, b.note].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className={td}>{billCategory(t, b.category)}</td>
                  <td className={`${td} tabular-nums`}>{b.from === b.to ? b.from : t('profitability.bills.range', { from: b.from, to: b.to })}</td>
                  <td className={td}>{storeName(b.tenant_id)}</td>
                  <td className={`${td} text-end tabular-nums`}>
                    <span className="block font-semibold">{inr(b.amount_inr)}</span>
                    {b.currency !== 'INR' && <span className="block text-[11px] text-foreground-muted">{`${b.currency} ${b.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}</span>}
                  </td>
                  <td className={`${td} text-xs text-foreground-muted`}>{b.created_by ?? '–'}</td>
                  <td className={`${td} text-end`}>
                    <DeleteBillButton id={b.id} label={`${billerLabel(b.provider)} ${b.from}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 className="mt-5 mb-2 text-xs font-semibold text-foreground">{t('profitability.bills.notPulled')}</h4>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {/* i18n-keys: controller.console.profitability.gaps.* */}
        {BILL_GAPS.map(g => {
          const gap = (part: 'title' | 'body' | 'needs') => (t.has(`profitability.gaps.${g.key}.${part}`) ? t(`profitability.gaps.${g.key}.${part}`) : g[part])
          return (
            <li key={g.key} data-list-card="" className="min-w-0 rounded-xl border border-border-default p-3">
              <p className="text-sm font-semibold text-foreground">{gap('title')}</p>
              <p className="mt-1 text-xs text-foreground-muted">{gap('body')}</p>
              <p className="mt-2 text-xs text-foreground">{gap('needs')}</p>
            </li>
          )
        })}
      </ul>
    </DashCard>
  )
}
