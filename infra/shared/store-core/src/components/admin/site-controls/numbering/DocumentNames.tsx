'use client'

import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pencil } from 'lucide-react'
import {
  DEFAULT_DOCUMENT_NAMES,
  NAMED_DOCUMENTS,
  NAME_DATES,
  NAME_PARTS,
  documentFileName,
  nameRuleProblem,
  type DocumentNames as Names,
  type NameDate,
  type NameFacts,
  type NamePart,
  type NamedDocument,
} from '@jeffi/api-contracts'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { SectionCard } from '@/components/admin/site-controls/controls'
import IconButton from '@/components/ui/IconButton'
import Ltr from '@/components/ui/Ltr'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'

type Target = NamedDocument | 'all'
interface Loaded {
  names: Names
  timeZone: string
  store: string
}

// Made-up records for the examples.
const SAMPLE: Record<NamedDocument, Pick<NameFacts, 'number' | 'title'>> = {
  invoice: { number: 'INV-0042' }, receipt: { number: 'CS-0042' }, quotation: { number: 'QT-0042' }, purchase_order: { number: 'PO-0042' },
  packing_slip: { number: 'ORD-0042' }, shipping_label: { number: 'ORD-0042' }, order_documents: { number: 'ORD-0042' },
  item_labels: { number: '50x25' }, shelf_labels: { number: 'A-01-03' }, brochure: { title: 'New-arrivals' }, list: { title: 'Orders' },
}
const PRESETS = ['{document}_{number}_{date}', '{date}_{document}_{number}', '{number}_{document}_{date}', '{document}_{number}_{party}_{date}']
const PARTY = 'Sample-Customer'
const bare = (name: string) => name.replace(/\.\w+$/, '')

// A long name wraps after an underscore, never inside ".pdf".
const wrappable = (name: string) => (name.match(/[^_]*_|[^_]+$/g) ?? []).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)

/** Site Controls › Numbers: one rule for the file name of every download, and a rule of its own where a kind has one. */
export default function DocumentNames() {
  const canWrite = useCanWrite('settings')
  const t = useTranslations('admin.core')
  const { showToast } = useToast()
  const [data, setData] = useState<Loaded | null>(null)
  const [editing, setEditing] = useState<Target | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/settings/document-names').catch(() => null)
    if (res?.ok) setData(await res.json())
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const save = async (names: Names) => {
    setSaving(true)
    const res = await fetch('/api/admin/settings/document-names', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(names) }).catch(() => null)
    const body = await res?.json().catch(() => null)
    setSaving(false)
    if (!res?.ok) return showToast(body?.error || t('siteControls.toast.saveFailed'), 'error')
    showToast(t('siteControls.fileNames.saved'), 'success')
    setData(d => d && { ...d, names })
    setEditing(null)
  }

  const names = data?.names ?? DEFAULT_DOCUMENT_NAMES
  const example = (n: Names, kind: Target) =>
    documentFileName(n, kind === 'all' ? 'invoice' : kind, { ...SAMPLE[kind === 'all' ? 'invoice' : kind], party: PARTY, store: data?.store || 'My-store', timeZone: data?.timeZone ?? 'UTC' }, kind === 'list' ? 'csv' : 'pdf')
  const label = (kind: Target) => t(`siteControls.fileNames.kinds.${kind}`)
  const without = (kind: Target): Names => {
    if (kind === 'all') return { ...names, all: DEFAULT_DOCUMENT_NAMES.all, date: DEFAULT_DOCUMENT_NAMES.date }
    const { [kind]: _own, ...kinds } = names.kinds
    return { ...names, kinds }
  }
  const own = (kind: Target) => (kind === 'all' ? names.all !== DEFAULT_DOCUMENT_NAMES.all || names.date !== DEFAULT_DOCUMENT_NAMES.date : names.kinds[kind] !== undefined)

  return (
    <SectionCard title={t('siteControls.fileNames.title')} description={t('siteControls.fileNames.description')}>
      {!data ? (
        <p className="text-sm text-foreground-muted">{t('siteControls.numbers.reading')}</p>
      ) : (
        <ul className="divide-y divide-border-default">
          {(['all', ...NAMED_DOCUMENTS] as const).map(kind => (
            <li key={kind} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{label(kind)}</span>
                  {kind !== 'all' && <Badge tone={own(kind) ? 'blue' : 'muted'}>{own(kind) ? t('siteControls.fileNames.own') : t('siteControls.fileNames.same')}</Badge>}
                </div>
                <p className="mt-0.5 break-words font-mono text-xs text-foreground-muted"><Ltr>{wrappable(example(names, kind))}</Ltr></p>
              </div>
              <IconButton icon={Pencil} label={t('siteControls.fileNames.edit', { kind: label(kind) })} onClick={() => setEditing(kind)} className="shrink-0" />
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RuleEditor
          key={editing}
          kind={editing}
          title={t('siteControls.fileNames.edit', { kind: label(editing) })}
          start={editing === 'all' ? names.all : names.kinds[editing] ?? names.all}
          date={names.date}
          example={(rule, date) => example(editing === 'all' ? { ...names, all: rule, date } : { ...names, kinds: { ...names.kinds, [editing]: rule } }, editing)}
          canWrite={canWrite}
          saving={saving}
          onClose={() => setEditing(null)}
          onSave={(rule, date) => save(editing === 'all' ? { ...names, all: rule, date } : { ...names, kinds: { ...names.kinds, [editing]: rule } })}
          onReset={own(editing) ? () => save(without(editing)) : undefined}
        />
      )}
    </SectionCard>
  )
}

function RuleEditor({ kind, title, start, date: startDate, example, canWrite, saving, onClose, onSave, onReset }: {
  kind: Target
  title: string
  start: string
  date: NameDate
  example: (rule: string, date: NameDate) => string
  canWrite: boolean
  saving: boolean
  onClose: () => void
  onSave: (rule: string, date: NameDate) => void
  onReset?: () => void
}) {
  const t = useTranslations('admin.core')
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [rule, setRule] = useState(start)
  const [date, setDate] = useState(startDate)
  const problem = nameRuleProblem(rule)
  const off = !canWrite || saving

  // At the cursor; after a letter or another part a separator goes in between.
  const add = (part: NamePart) => {
    const at = input.current?.selectionStart ?? rule.length
    const before = rule.slice(0, at)
    const text = `${before && !/[\s._-]$/.test(before) ? '_' : ''}{${part}}`
    setRule(before + text + rule.slice(at))
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(at + text.length, at + text.length)
    })
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={title}
      footer={
        canWrite ? (
          <>
            {onReset && <FormButton type="button" variant="secondary" disabled={saving} onClick={onReset}>{t(kind === 'all' ? 'siteControls.fileNames.standard' : 'siteControls.fileNames.back')}</FormButton>}
            <FormButton type="button" pending={saving} disabled={!!problem} onClick={() => onSave(rule.trim(), date)}>{t('siteControls.numbers.save')}</FormButton>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <FormField label={t('siteControls.numbers.start')} htmlFor={`${id}-start`}>
          <AdminSelect id={`${id}-start`} disabled={off} value={PRESETS.includes(rule) ? rule : ''} placeholder={t('siteControls.numbers.startPlaceholder')} options={PRESETS.map(p => ({ value: p, label: bare(example(p, date)) }))} onChange={setRule} />
        </FormField>
        {kind === 'all' && (
          <FormField label={t('siteControls.fileNames.dateStyle')} htmlFor={`${id}-date`}>
            <AdminSelect id={`${id}-date`} disabled={off} value={date} options={NAME_DATES.map(d => ({ value: d, label: bare(example('{date}', d)) }))} onChange={v => setDate(v as NameDate)} />
          </FormField>
        )}
        <FormField label={t('siteControls.fileNames.field')} htmlFor={`${id}-rule`} hint={t('siteControls.fileNames.hint')} error={problem ? t('siteControls.fileNames.problem') : undefined}>
          <TextInput ref={input} id={`${id}-rule`} dir="ltr" value={rule} disabled={off} autoComplete="off" spellCheck={false} onChange={e => setRule(e.target.value)} />
        </FormField>
        {canWrite && (
          <div>
            <h3 className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('siteControls.numbers.addPart')}</h3>
            <div className="flex flex-wrap gap-2">
              {NAME_PARTS.map(p => (
                <FormButton key={p} type="button" variant="secondary" disabled={saving} onClick={() => add(p)}>{t(`siteControls.fileNames.parts.${p}`)}</FormButton>
              ))}
            </div>
          </div>
        )}
        <section aria-live="polite" className="rounded-lg border border-border-default bg-surface-secondary p-3">
          <span className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('siteControls.numbers.example')}</span>
          <p className="mt-1 break-words font-mono text-base font-semibold text-foreground"><Ltr>{problem ? '–' : wrappable(example(rule, date))}</Ltr></p>
        </section>
      </div>
    </Dialog>
  )
}
