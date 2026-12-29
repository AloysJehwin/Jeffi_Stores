'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScanText, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, btnGhost } from '@/components/admin/kit/core'
import { FormGrid } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import { readableInputs } from '@controller/lib/outreach/notes-fields'
import { groupInputs, humanize, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import TypedInput from './TypedInput'
import { EXEC_API, type InputRow, type RowIssue } from './types'

type Read = { found: Record<string, string | number>; dropped: { name: string; value: string }[]; failed?: boolean }

const empty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !v.trim())

/**
 * One lead's inputs as a form: under the headings the trigger gives them, the boxed input first worth filling. With
 * an input named notes, "Read the notes" fills the empty fields from them (only what is written there) and says what it
 * read and what it left out, before anything starts. `below` goes under the subject field.
 */
export default function InputsForm({ inputs, row, onChange, issue, disabled, subject, below }: { inputs: WorkflowInput[]; row: InputRow; onChange: (row: InputRow) => void; issue?: RowIssue; disabled?: boolean; subject?: string | null; below?: ReactNode }) {
  const t = useTranslations('controller.workflows.executions.inputsForm')
  const ti = useTranslations('controller.workflows.executions.inputs')
  const tw = useTranslations('controller.workflows')
  const tc = useTranslations('common')
  const box = useRef<HTMLDivElement | null>(null)
  const [reading, setReading] = useState(false)
  const [read, setRead] = useState<Read | null>(null)
  const names = inputs.map(i => i.name)
  const readable = readableInputs(names)
  const notes = typeof row.notes === 'string' ? row.notes : ''
  const labelOf = (name: string) => {
    const f = inputs.find(i => i.name === name)
    return f?.label ?? humanize(name)
  }
  // A start with a field left out or wrong brings the first one into view, on a phone too.
  useEffect(() => {
    if (issue?.missing.length || issue?.problems?.length || issue?.error) box.current?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [issue])
  const fieldError = (name: string) => issue?.problems?.find(p => p.field === name)?.message ?? (issue?.missing.includes(name) ? ti('isRequired') : undefined)

  async function readNotes() {
    setReading(true)
    const { ok, data } = await api<Read & { error?: string }>(`${EXEC_API}/read-notes`, { method: 'POST', json: { notes, names, values: row } })
    setReading(false)
    if (!ok) return setRead({ found: {}, dropped: [], failed: true })
    // Only what is still empty: a field typed while it read stays as typed.
    const fill = Object.fromEntries(Object.entries(data.found ?? {}).filter(([k]) => empty(row[k])))
    if (Object.keys(fill).length) onChange({ ...row, ...fill })
    setRead({ found: fill, dropped: data.dropped ?? [], failed: !!data.error })
  }

  const notesTools = readable.length > 0 && (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} disabled={disabled || reading || !notes.trim()} onClick={readNotes}>
          <ScanText size={14} aria-hidden /> {reading ? t('reading') : t('readNotes')}
        </button>
        <span className="text-xs text-foreground-muted">{t('readHint')}</span>
      </div>
      {read && (
        <div role="status" className="space-y-1 rounded-lg border border-border-default bg-surface-secondary p-2 text-xs text-foreground" data-testid="notes-read">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {read.failed && <p className="text-amber-700 dark:text-amber-400">{t('readFailed')}</p>}
              {!read.failed && <p className="font-medium">{Object.keys(read.found).length ? t('readTitle') : t('readNothing')}</p>}
            </div>
            <IconButton icon={X} size="sm" label={tc('actions.close')} onClick={() => setRead(null)} />
          </div>
          {Object.keys(read.found).length > 0 && (
            <ul className="space-y-0.5">
              {Object.entries(read.found).map(([k, v]) => (
                <li key={k} className="break-words">
                  <span className="text-foreground-muted">{labelOf(k)}:</span> {String(v).replace(/\n/g, ', ')}
                </li>
              ))}
            </ul>
          )}
          {read.dropped.length > 0 && <p className="break-words text-foreground-muted">{t('readDropped', { items: read.dropped.map(d => `${labelOf(d.name)}: ${d.value}`).join('; ') })}</p>}
          {Object.keys(read.found).length > 0 && <p className="text-foreground-muted">{t('readCheck')}</p>}
        </div>
      )}
    </div>
  )

  return (
    <div ref={box} className="space-y-5" data-testid="inputs-form">
      {groupInputs(inputs).map(g => (
        <section key={g.group ?? ''} className="space-y-3">
          {g.group && <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{g.group}</h3>}
          <FormGrid>
            {g.inputs.map(f => {
              const wide = f.highlight || f.type === 'long_text' || f.type === 'json'
              const input = f.name === subject ? { ...f, description: [f.description, tw('testRun.subjectNote')].filter(Boolean).join(' · ') } : f
              return (
                <div key={f.name} className={`min-w-0 ${wide ? 'md:col-span-2' : ''} ${f.highlight ? 'rounded-lg border border-accent-500/50 bg-accent-500/10 p-3' : ''}`} data-highlight={f.highlight ? '' : undefined}>
                  <TypedInput input={input} value={row[f.name]} onChange={v => onChange({ ...row, [f.name]: v })} error={fieldError(f.name)} disabled={disabled} />
                  {f.name === subject && below}
                  {f.name === 'notes' && notesTools}
                </div>
              )
            })}
          </FormGrid>
        </section>
      ))}
      {issue?.error && <p role="alert" className="break-words text-xs text-red-600 dark:text-red-400">{issue.error}</p>}
    </div>
  )
}
