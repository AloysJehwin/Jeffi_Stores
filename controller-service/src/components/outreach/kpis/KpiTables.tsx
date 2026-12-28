'use client'

import { useTranslations } from 'next-intl'
import { count, pct } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import type { CardCol } from '@/components/admin/kit/stacked-card'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { FlagCount } from '@controller/lib/outreach/kpis/formulas'
import type { ToolUse } from '@controller/lib/outreach/kpis/load'
import type { NamedRow } from '@controller/lib/outreach/kpis/report'
import { TAB_AREAS, type AreaOf } from './areas'
import { oneDecimal, secondsToMs, useDuration } from './format'
import PhoneCards from './PhoneCards'

const COLS = ['calls', 'answered', 'accepted', 'nextStep', 'putOff', 'questions', 'duration'] as const
const th = 'px-3 py-2 text-end font-medium whitespace-nowrap'
const td = 'px-3 py-2 text-end tabular-nums text-foreground'

// i18n-keys: controller.workflows.kpis.groups.cols.*
/** The same KPIs per workflow, workflow version or agent version (the reference's by-version table). */
export function GroupTable({ title, rows, name }: { title: string; rows: NamedRow[]; name: (r: NamedRow) => string }) {
  const t = useTranslations('controller.workflows.kpis.groups')
  const dur = useDuration()
  const phone = useIsMobile()
  // A phone card keeps the four that decide; the table has them all.
  const cards: CardCol<NamedRow>[] = [
    { key: 'name', label: '', render: name },
    { key: 'calls', label: t('cols.calls'), render: r => count(r.calls) },
    { key: 'nextStep', label: t('cols.nextStep'), render: r => pct(r.nextStepRate) },
    { key: 'accepted', label: t('cols.accepted'), render: r => pct(r.acceptRate) },
    { key: 'putOff', label: t('cols.putOff'), render: r => pct(r.aiPutOffRate) },
  ]
  return (
    <Card title={title} hint={t('hint')} flush>
      {rows.length && phone ? (
        <PhoneCards rows={rows} cols={cards} rowKey={r => r.key} />
      ) : rows.length ? (
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[640px] text-xs">
            <thead className="text-start text-foreground-muted">
              <tr className="border-b border-border-default">
                <th scope="col" className="px-4 py-2 font-medium sm:px-5">
                  {t('cols.name')}
                </th>
                {COLS.map(c => (
                  <th key={c} scope="col" className={th}>
                    {t(`cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map(r => (
                <tr key={r.key}>
                  <td className="max-w-[18rem] truncate px-4 py-2 text-foreground sm:px-5" title={name(r)}>
                    {name(r)}
                  </td>
                  <td className={td}>{count(r.calls)}</td>
                  <td className={td}>{count(r.answered)}</td>
                  <td className={td}>{pct(r.acceptRate)}</td>
                  <td className={td}>{pct(r.nextStepRate)}</td>
                  <td className={td}>{pct(r.aiPutOffRate)}</td>
                  <td className={td}>{oneDecimal(r.questionsPerCall)}</td>
                  <td className={td}>{dur(secondsToMs(r.avgDurationS))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-4 pb-5 text-center text-xs text-foreground-muted">{t('empty')}</p>
      )}
    </Card>
  )
}

// i18n-keys: controller.workflows.kpis.flags.names.*
/** What the call flags settled on answered calls: one bar per value. */
export function FlagsCard({ flags }: { flags: FlagCount[] }) {
  const t = useTranslations('controller.workflows.kpis.flags')
  return (
    <Card title={t('title')} hint={t('hint')}>
      {flags.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {flags.map(f => (
            <div key={f.name} className="min-w-0">
              <p className="mb-1.5 text-xs font-semibold text-foreground">{t(`names.${f.name}`)}</p>
              <ul className="space-y-1.5">
                {f.values.slice(0, 6).map(v => (
                  <li key={v.value} className="text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="min-w-0 truncate text-foreground-muted">{v.value.replace(/_/g, ' ')}</span>
                      <span className="shrink-0 tabular-nums text-foreground">{count(v.count)}</span>
                    </div>
                    <div className="mt-0.5 h-1.5 rounded-full bg-surface-secondary">
                      <div className="h-full rounded-full bg-accent-500" style={{ width: `${Math.max(2, (v.count / f.total) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-xs text-foreground-muted">{t('empty')}</p>
      )}
    </Card>
  )
}

/** The agent's tool calls on these calls, per tool. */
export function ToolsCard({ tools }: { tools: ToolUse[] }) {
  const t = useTranslations('controller.workflows.kpis.tools')
  const phone = useIsMobile()
  const cards: CardCol<ToolUse>[] = [
    { key: 'tool', label: '', render: x => <span className="font-mono">{x.tool}</span> },
    { key: 'calls', label: t('cols.calls'), render: x => count(x.calls) },
    { key: 'ok', label: t('cols.ok'), render: x => count(x.ok) },
    { key: 'failed', label: t('cols.failed'), render: x => <span className={x.failed ? 'text-red-600 dark:text-red-400' : ''}>{count(x.failed)}</span> },
    { key: 'topError', label: t('cols.topError'), render: x => x.topError ?? '-' },
  ]
  return (
    <Card title={t('title')} hint={t('hint')} flush>
      {tools.length && phone ? (
        <PhoneCards rows={tools} cols={cards} rowKey={x => x.tool} />
      ) : tools.length ? (
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[520px] text-xs">
            <thead className="text-start text-foreground-muted">
              <tr className="border-b border-border-default">
                <th scope="col" className="px-4 py-2 font-medium sm:px-5">
                  {t('cols.tool')}
                </th>
                <th scope="col" className={th}>
                  {t('cols.calls')}
                </th>
                <th scope="col" className={th}>
                  {t('cols.ok')}
                </th>
                <th scope="col" className={th}>
                  {t('cols.failed')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('cols.topError')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {tools.map(x => (
                <tr key={x.tool}>
                  <td className="px-4 py-2 font-mono text-foreground sm:px-5">{x.tool}</td>
                  <td className={td}>{count(x.calls)}</td>
                  <td className={td}>{count(x.ok)}</td>
                  <td className={`${td} ${x.failed ? 'text-red-600 dark:text-red-400' : ''}`}>{count(x.failed)}</td>
                  <td className="max-w-[20rem] truncate px-3 py-2 text-foreground-muted" title={x.topError ?? undefined}>
                    {x.topError ?? '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-4 pb-5 text-center text-xs text-foreground-muted">{t('empty')}</p>
      )}
    </Card>
  )
}

/** The comparison tables, flags and tools. The per-workflow table only where more than one workflow is in view. */
export default function KpiTables({
  report,
  oneWorkflow,
  area = TAB_AREAS,
}: {
  report: { workflows: NamedRow[]; versions: NamedRow[]; agents: NamedRow[]; flags: FlagCount[]; tools: ToolUse[] }
  oneWorkflow: boolean
  area?: AreaOf
}) {
  const t = useTranslations('controller.workflows.kpis.groups')
  const wfName = (r: NamedRow) => r.workflowName ?? t('deleted')
  return (
    <div className="space-y-4">
      {!oneWorkflow && (
        <WidgetArea area={area('by_workflow')} kind="blocks" cols={1}>
          <GroupTable key="workflows" title={t('workflows')} rows={report.workflows} name={wfName} />
        </WidgetArea>
      )}
      <WidgetArea area={area('by_version')} kind="blocks" cols={2} className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <GroupTable key="versions" title={t('versions')} rows={report.versions} name={r => t('versionOf', { name: wfName(r), version: r.version ?? '?' })} />
        <GroupTable key="agents" title={t('agents')} rows={report.agents} name={r => r.agentRef ?? '-'} />
      </WidgetArea>
      <WidgetArea area={area('flags_tools')} kind="blocks" cols={2} className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <FlagsCard key="flags" flags={report.flags} />
        <ToolsCard key="tools" tools={report.tools} />
      </WidgetArea>
    </div>
  )
}
