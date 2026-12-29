'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight } from 'lucide-react'
import type { TemplateFillButton, TemplateScenarioFill } from '@/lib/ai/template-scenario.schema'
import type { EditorFieldSnapshot } from '@/lib/ai/scenario-fill-apply'

type Channel = 'whatsapp' | 'sms' | 'email'
type T = ReturnType<typeof useTranslations<'admin.customers'>>

interface Props {
  channel: Channel
  current: EditorFieldSnapshot
  proposed: TemplateScenarioFill
}

interface Row {
  key: string
  label: string
  before: string
  after: string
  mono?: boolean
  /** How the value is drawn, when not as it is. */
  draw?: (value: string) => ReactNode
}

function formatButtons(bs: TemplateFillButton[] | undefined): string {
  if (!bs || bs.length === 0) return ''
  return bs.map(b => `${b.type.padEnd(12)} ${b.label}${b.value ? ' → ' + b.value : ''}`).join('\n')
}

/** The arrow to a button's link turns round where lines run from the right. */
const drawButtons = (value: string) =>
  value.split(' → ').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <> <span aria-hidden className="inline-block rtl:-scale-x-100">→</span> </>}
      {part}
    </Fragment>
  ))

function rowsFor(t: T, channel: Channel, current: EditorFieldSnapshot, proposed: TemplateScenarioFill): Row[] {
  const rows: Row[] = [
    { key: 'name', label: t('templates.diff.name'), before: current.name || '', after: proposed.name || '' },
  ]
  if (channel === 'email') {
    rows.push({ key: 'subject', label: t('templates.diff.subject'), before: current.subject || '', after: proposed.subject || '' })
    rows.push({ key: 'preview', label: t('templates.diff.preview'), before: current.preview || '', after: proposed.preview || '' })
  }
  rows.push({ key: 'body', label: t('templates.diff.body'), before: current.body || '', after: proposed.body || '' })
  rows.push({
    key: 'placeholders',
    label: t('templates.diff.placeholders'),
    before: (current.placeholders || []).join('\n'),
    after: (proposed.placeholders || []).join('\n'),
    mono: true,
  })
  if (channel !== 'sms') {
    rows.push({
      key: 'buttons',
      label: t('templates.diff.buttons'),
      before: formatButtons(current.buttons),
      after: formatButtons(proposed.buttons),
      mono: true,
      draw: drawButtons,
    })
  }
  if (channel !== 'sms' && (current.image_url || proposed.image_url)) {
    rows.push({
      key: 'image',
      label: t('templates.diff.headerImage'),
      before: current.image_url || '',
      after: proposed.image_url || '',
      mono: true,
    })
  }
  return rows
}

/** Side-by-side current vs proposed per field. Changed rows open by default; unchanged rows collapse. */
export default function ScenarioFillDiff({ channel, current, proposed }: Props) {
  const t = useTranslations('admin.customers')
  const rows = rowsFor(t, channel, current, proposed)
  return (
    <div className="space-y-2">
      {rows.map(row => (
        <DiffRow key={row.key} row={row} />
      ))}
    </div>
  )
}

function DiffRow({ row }: { row: Row }) {
  const t = useTranslations('admin.customers')
  const changed = row.before !== row.after
  const [open, setOpen] = useState(changed)
  const cellBase = row.mono ? 'font-mono text-[11px] leading-snug' : 'text-xs leading-snug'
  return (
    <div className="rounded-lg border border-border-default bg-surface">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 max-md:min-h-control text-start text-xs font-medium text-foreground-secondary hover:bg-surface-secondary"
      >
        <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
          <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
          {row.label}
        </span>
        <span
          className={`text-[10px] uppercase tracking-wide ${changed ? 'text-amber-600 dark:text-amber-400' : 'text-foreground-muted'}`}
        >
          {changed ? t('templates.diff.changed') : t('templates.diff.unchanged')}
        </span>
      </button>
      {open && (
        <div className="grid grid-cols-1 gap-2 border-t border-border-default p-3 sm:grid-cols-2">
          <DiffCell label={t('templates.diff.current')} value={row.before} draw={row.draw} tone={changed ? 'before' : 'muted'} cls={cellBase} />
          <DiffCell label={t('templates.diff.proposed')} value={row.after} draw={row.draw} tone={changed ? 'after' : 'muted'} cls={cellBase} />
        </div>
      )}
    </div>
  )
}

function DiffCell({ label, value, draw, tone, cls }: { label: string; value: string; draw?: Row['draw']; tone: 'before' | 'after' | 'muted'; cls: string }) {
  const t = useTranslations('admin.customers')
  const paint =
    tone === 'before'
      ? 'bg-rose-500/5 text-rose-700 dark:text-rose-400'
      : tone === 'after'
        ? 'bg-emerald-500/5 text-emerald-700 dark:text-emerald-400'
        : 'bg-surface-secondary text-foreground-secondary'
  const content: ReactNode = value ? (draw?.(value) ?? value) : <em className="not-italic text-foreground-muted">{t('templates.diff.empty')}</em>
  return (
    <div>
      <div className="mb-1 text-[10px] uppercase tracking-wide text-foreground-muted">{label}</div>
      <pre className={`whitespace-pre-wrap break-words rounded-md px-2 py-1.5 ${paint} ${cls}`}>{content}</pre>
    </div>
  )
}
