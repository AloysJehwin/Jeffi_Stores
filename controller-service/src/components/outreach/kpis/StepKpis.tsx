'use client'

import { useTranslations } from 'next-intl'
import { ChartCard } from '@/components/admin/kit/charts'
import { count, pct } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import type { CardCol } from '@/components/admin/kit/stacked-card'
import { GroupLabel } from '@/components/admin/kit/stats'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { AskRow, StepRow, WorkflowSteps } from '@controller/lib/outreach/kpis/workflow'
import type { AreaOf } from './areas'
import { useWaitTime } from './format'
import PhoneCards from './PhoneCards'

const head = 'px-4 py-2 font-medium sm:px-5'
const th = 'px-3 py-2 text-end font-medium whitespace-nowrap'
const td = 'px-3 py-2 text-end tabular-nums text-foreground'
const name = 'max-w-[16rem] truncate px-4 py-2 text-foreground sm:px-5'
const label = (r: { label: string }) => r.label

/** Runs that reached each real step of the workflow, in run order, as a share of the runs started. */
export function StepFunnel({ rows }: { rows: StepRow[] }) {
  const t = useTranslations('controller.workflows.kpis.steps.funnel')
  // The busiest step sets the scale: runs of an older version may not have passed this graph's trigger.
  const top = Math.max(0, ...rows.map(r => r.runs))
  if (!top) return <p className="text-xs text-foreground-muted">{t('empty')}</p>
  return (
    <ol className="space-y-2.5">
      {rows.map(s => (
        <li key={s.nodeId} className="text-xs">
          <div className="flex justify-between gap-x-2">
            <span title={s.label} className="min-w-0 truncate text-foreground">
              {s.label}
            </span>
            <span className="shrink-0 tabular-nums text-foreground-muted">
              {count(s.runs)}
              {s.ofFirst != null && ` · ${pct(s.ofFirst)}`}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-surface-secondary">
            <div className="h-full rounded-full bg-accent-500" style={{ width: `${s.runs ? Math.min(100, Math.max(2, (s.runs / top) * 100)) : 0}%` }} />
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Where runs failed, were held back or retried, worst first, with the error seen most. */
export function StepFailures({ rows }: { rows: StepRow[] }) {
  const t = useTranslations('controller.workflows.kpis.steps.failures')
  const phone = useIsMobile()
  if (!rows.length) return <p className="px-4 pb-5 text-center text-xs text-foreground-muted">{t('empty')}</p>
  if (phone) {
    const cols: CardCol<StepRow>[] = [
      { key: 'step', label: '', render: label },
      { key: 'failed', label: t('failed'), render: r => <span className={r.failed ? 'text-red-600 dark:text-red-400' : ''}>{count(r.failed)}</span> },
      { key: 'rate', label: t('rate'), render: r => pct(r.failRate) },
      { key: 'held', label: t('held'), render: r => count(r.held) },
      { key: 'error', label: t('error'), render: r => r.topError ?? '-' },
    ]
    return <PhoneCards rows={rows} cols={cols} rowKey={r => r.nodeId} />
  }
  return (
    <div className="overflow-x-auto pb-2">
      <table className="w-full min-w-[560px] text-xs">
        <thead className="text-start text-foreground-muted">
          <tr className="border-b border-border-default">
            <th scope="col" className={head}>
              {t('step')}
            </th>
            <th scope="col" className={th}>
              {t('failed')}
            </th>
            <th scope="col" className={th}>
              {t('rate')}
            </th>
            <th scope="col" className={th}>
              {t('held')}
            </th>
            <th scope="col" className={th}>
              {t('retries')}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {t('error')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {rows.map(r => (
            <tr key={r.nodeId}>
              <td className={name} title={r.label}>
                {r.label}
              </td>
              <td className={`${td} ${r.failed ? 'text-red-600 dark:text-red-400' : ''}`}>{count(r.failed)}</td>
              <td className={td}>{pct(r.failRate)}</td>
              <td className={td}>{count(r.held)}</td>
              <td className={td}>{count(r.retries)}</td>
              <td className="max-w-[18rem] truncate px-3 py-2 text-foreground-muted" title={r.topError ?? undefined}>
                {r.topError ?? '-'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** How long runs waited at each step that parks them, and how many wait there now. */
export function StepWaits({ rows }: { rows: StepRow[] }) {
  const t = useTranslations('controller.workflows.kpis.steps.waits')
  const dur = useWaitTime()
  const phone = useIsMobile()
  if (phone) {
    const cols: CardCol<StepRow>[] = [
      { key: 'step', label: '', render: label },
      { key: 'waited', label: t('waited'), render: r => count(r.waited) },
      { key: 'median', label: t('median'), render: r => dur(r.waitP50Ms) },
      { key: 'p90', label: t('p90'), render: r => dur(r.waitP90Ms) },
      { key: 'still', label: t('still'), render: r => count(r.stillWaiting) },
    ]
    return <PhoneCards rows={rows} cols={cols} rowKey={r => r.nodeId} />
  }
  return (
    <div className="overflow-x-auto pb-2">
      <table className="w-full min-w-[480px] text-xs">
        <thead className="text-start text-foreground-muted">
          <tr className="border-b border-border-default">
            <th scope="col" className={head}>
              {t('step')}
            </th>
            <th scope="col" className={th}>
              {t('waited')}
            </th>
            <th scope="col" className={th}>
              {t('median')}
            </th>
            <th scope="col" className={th}>
              {t('p90')}
            </th>
            <th scope="col" className={th}>
              {t('still')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {rows.map(r => (
            <tr key={r.nodeId}>
              <td className={name} title={r.label}>
                {r.label}
              </td>
              <td className={td}>{count(r.waited)}</td>
              <td className={td}>{dur(r.waitP50Ms)}</td>
              <td className={td}>{dur(r.waitP90Ms)}</td>
              <td className={td}>{count(r.stillWaiting)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Each question asked on WhatsApp: runs that asked, how many were answered, not answered by the deadline, or stopped. */
export function StepAsks({ rows }: { rows: AskRow[] }) {
  const t = useTranslations('controller.workflows.kpis.steps.asks')
  const dur = useWaitTime()
  const phone = useIsMobile()
  const answered = (r: AskRow) => (r.answerRate == null ? count(r.answered) : t('answeredRate', { count: r.answered, rate: pct(r.answerRate) }))
  if (phone) {
    const cols: CardCol<AskRow>[] = [
      { key: 'step', label: '', render: label },
      { key: 'asked', label: t('asked'), render: r => count(r.asked) },
      { key: 'answered', label: t('answered'), render: answered },
      { key: 'noAnswer', label: t('noAnswer'), render: r => count(r.noAnswer) },
      { key: 'still', label: t('still'), render: r => count(r.stillWaiting) },
    ]
    return <PhoneCards rows={rows} cols={cols} rowKey={r => r.nodeId} />
  }
  return (
    <div className="overflow-x-auto pb-2">
      <table className="w-full min-w-[560px] text-xs">
        <thead className="text-start text-foreground-muted">
          <tr className="border-b border-border-default">
            <th scope="col" className={head}>
              {t('step')}
            </th>
            {(['asked', 'answered', 'noAnswer', 'stopped', 'still', 'median'] as const).map(c => (
              <th key={c} scope="col" className={th}>
                {t(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {rows.map(r => (
            <tr key={r.nodeId}>
              <td className={name} title={r.label}>
                {r.label}
              </td>
              <td className={td}>{count(r.asked)}</td>
              <td className={td}>{answered(r)}</td>
              <td className={td}>{count(r.noAnswer)}</td>
              <td className={td}>{count(r.stopped)}</td>
              <td className={td}>{count(r.stillWaiting)}</td>
              <td className={td}>{dur(r.waitP50Ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The workflow's own steps: how far its runs got, where they failed or were held, how long they waited, and its questions. */
export default function StepKpis({ steps, tests = false, area }: { steps: WorkflowSteps | null; tests?: boolean; area: AreaOf }) {
  const t = useTranslations('controller.workflows.kpis')
  return (
    <section className="space-y-2">
      <GroupLabel title={t('sections.steps')} hint={steps ? t(tests ? 'sections.stepsHintTests' : 'sections.stepsHint') : t('sections.stepsNotSplit')} />
      {steps && (
        <WidgetArea area={area('steps')} kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard key="funnel" title={t('steps.funnel.title')} hint={t('steps.funnel.hint')}>
            <StepFunnel rows={steps.funnel} />
          </ChartCard>
          <Card key="failures" title={t('steps.failures.title')} hint={t('steps.failures.hint')} flush>
            <StepFailures rows={steps.failures} />
          </Card>
          {steps.waits.length > 0 && (
            <Card key="waits" title={t('steps.waits.title')} hint={t('steps.waits.hint')} flush>
              <StepWaits rows={steps.waits} />
            </Card>
          )}
          {steps.asks.length > 0 && (
            <Card key="asks" title={t('steps.asks.title')} hint={t('steps.asks.hint')} flush>
              <StepAsks rows={steps.asks} />
            </Card>
          )}
        </WidgetArea>
      )}
    </section>
  )
}
