import Link from 'next/link'
import { DashCard } from '@/components/admin/dashboard'
import type { Period } from '@/lib/overview/period'
import type { StoreProfitRow } from '@controller/lib/overviews/profitability'
import { inr, pctOf, profitHref } from './palette'

const th = 'pb-2 pl-3 first:pl-0 text-[11px] font-medium uppercase tracking-wide text-foreground-muted'
const td = 'py-2 pl-3 text-right text-sm tabular-nums text-foreground'

/** Every store billed or costing something this period: income, direct spend by kind, profit and margin. */
export function StoreProfitCard({ rows, period }: { rows: StoreProfitRow[]; period: Period }) {
  return (
    <DashCard title="Profit by store" hint="direct spend plus a share of overhead by income; open a store for its breakdown">
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">No store was billed or cost anything in this period.</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[920px]">
            <thead>
              <tr>
                <th className={`${th} text-left`}>Store</th>
                <th className={`${th} text-right`}>Income</th>
                <th className={`${th} text-right`}>AI</th>
                <th className={`${th} text-right`}>Servers</th>
                <th className={`${th} text-right`}>Messaging</th>
                <th className={`${th} text-right`}>Domains</th>
                <th className={`${th} text-right`}>Fees</th>
                <th className={`${th} text-right`}>Overhead</th>
                <th className={`${th} text-right`}>Spend</th>
                <th className={`${th} text-right`}>Profit</th>
                <th className={`${th} text-right`}>Margin</th>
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
        Direct: AI by the store&apos;s calls (scaled to the provider&apos;s bill), servers from the AWS bill where it carries the store&apos;s tag (else
        estimated), messages, domains and payment fees. Overhead: spend not tied to a store (Azure, shared AWS, the platform&apos;s own AI and
        messages), shared by each store&apos;s share of income.
      </p>
    </DashCard>
  )
}
