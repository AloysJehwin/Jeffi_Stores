import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { DashCard } from '@/components/admin/dashboard'
import type { Period } from '@/lib/overview/period'
import type { StoreProfitRow } from '@controller/lib/overviews/profitability'
import { inr, pctOf, profitHref } from './palette'

const th = 'pb-2 pl-3 first:pl-0 text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 pl-3 text-right text-sm tabular-nums text-foreground'

/** Every store billed or costing something this period: income, direct spend by kind, profit and margin. */
export function StoreProfitCard({ rows, period }: { rows: StoreProfitRow[]; period: Period }) {
  const t = useTranslations('controller.console')
  return (
    <DashCard title={t('profitability.cards.profitByStore')} hint={t('profitability.stores.hint')}>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.stores.empty')}</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[920px]">
            <thead>
              <tr>
                <th className={`${th} text-left`}>{t('profitability.stores.cols.store')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.income')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.ai')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.servers')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.messaging')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.domains')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.fees')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.overhead')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.spend')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.profit')}</th>
                <th className={`${th} text-right`}>{t('profitability.stores.cols.margin')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="max-w-[14rem] truncate py-2 pr-2 text-sm text-foreground" title={r.name}>
                    <Link href={profitHref(period, r.id)} className="font-medium hover:text-accent-600">
                      {r.name}
                    </Link>
                  </td>
                  <td className={`${td} font-semibold`}>{inr(r.billed)}</td>
                  <td className={td}>{inr(r.ai)}</td>
                  <td className={td}>{inr(r.servers)}</td>
                  <td className={td}>{inr(r.messaging)}</td>
                  <td className={td}>{inr(r.domains)}</td>
                  <td className={td}>{inr(r.fees ?? 0)}</td>
                  <td className={`${td} text-foreground-muted`}>{inr(r.overhead ?? 0)}</td>
                  <td className={td}>{inr(r.cost)}</td>
                  <td className={`${td} font-semibold ${r.net < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{inr(r.net)}</td>
                  <td className={`${td} text-foreground-muted`}>{pctOf(r.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[11px] text-foreground-muted">
        {t('profitability.stores.footnote')}
      </p>
    </DashCard>
  )
}
