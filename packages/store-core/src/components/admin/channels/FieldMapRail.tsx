'use client'

import { useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { api } from '@/components/admin/kit/core'
import { FileButton, FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { postForm } from '@/components/admin/marketplace/files'
import type { FieldMapScreen } from '@/lib/channel-standard/field-maps/screen'
import type { StandardChannel } from '@/lib/channel-standard/types'
import type { ColumnSource, TemplateSheet } from '@/lib/marketplace/catalog-export'
import { SearchPick, type PickOption } from './FieldMapEditor'
import { consoleApiBase } from '@/lib/marketplace/channels'

const NAME: Record<StandardChannel, string> = { amazon: 'Amazon', flipkart: 'Flipkart', myntra: 'Myntra', ajio: 'AJIO' }
const MANY = 8

type Read = { sheets: (TemplateSheet & { suggested: Record<string, ColumnSource> })[] }

/** Uploads the portal's blank category template, reads its columns (the export's inspect) and saves it as a category. */
export function AddCategory({ channel, primary, onAdded }: { channel: StandardChannel; primary?: boolean; onAdded: (name: string) => void }) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<Read | null>(null)
  const [sheet, setSheet] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const current = read?.sheets.find(s => s.name === sheet) ?? null

  const close = () => (setOpen(false), setRead(null), setName(''))

  async function onFile(file: File | undefined) {
    setRead(null)
    if (!file) return
    const form = new FormData()
    form.set('file', file)
    form.set('category', '')
    form.set('attributeKeys', '[]')
    setBusy(true)
    const r = await postForm<Read>(`${consoleApiBase(channel)}/listings/export?action=inspect`, form)
    setBusy(false)
    if (!r.ok || !r.data.sheets?.length) return toast.error(r.data.error || t('channels.fieldMap.rail.readFailed'))
    setRead(r.data)
    setSheet(r.data.sheets[0].name)
    setName(n => n || file.name.replace(/\.[^.]+$/, ''))
  }

  async function save() {
    if (!current || !name.trim()) return
    setBusy(true)
    const mapping = { sheet: current.name, headerRow: current.headerRow, dataStartRow: current.dataStartRow, columns: current.suggested, headers: current.headers, required: current.required }
    const r = await api(`/api/admin/channels/${channel}/field-maps`, { method: 'POST', json: { category: name.trim(), mapping } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('channels.fieldMap.rail.addFailed'))
    onAdded(name.trim())
    close()
  }

  if (!open)
    return (
      <FormButton type="button" variant={primary ? 'primary' : 'secondary'} icon={Plus} onClick={() => setOpen(true)} className={primary ? '' : 'w-full'}>
        {primary ? t('channels.fieldMap.rail.upload') : t('channels.fieldMap.rail.add')}
      </FormButton>
    )
  return (
    <div className="w-full space-y-3 text-start">
      <FormField label={t('channels.fieldMap.rail.blankFile', { channel: NAME[channel] })}>
        <FileButton aria-label={t('channels.fieldMap.rail.blankFile', { channel: NAME[channel] })} accept=".xlsx" showName disabled={busy} onFile={onFile} />
      </FormField>
      {current && (
        <>
          {read!.sheets.length > 1 && <FormField label={t('channels.fieldMap.rail.sheet')}><AdminSelect value={sheet} options={read!.sheets.map(s => ({ value: s.name, label: s.name }))} onChange={setSheet} /></FormField>}
          <FormField label={t('channels.fieldMap.rail.categoryName')} hint={t('channels.fieldMap.rail.columnsRead', { n: formatNumber(current.headers.filter(Boolean).length) })}>
            <TextInput value={name} onChange={e => setName(e.target.value)} maxLength={100} />
          </FormField>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <FormButton type="button" disabled={!current || !name.trim()} pending={busy} onClick={save}>{t('channels.fieldMap.rail.addConfirm')}</FormButton>
        <FormButton type="button" variant="secondary" onClick={close}>{tc('actions.cancel')}</FormButton>
      </div>
    </div>
  )
}

/** Left column of the field map: the channel's categories (or Amazon's product-type search) with coverage. */
export default function FieldMapRail({ channel, data, selected, onPick, searchTypes, onAdded, canWrite }: { channel: StandardChannel; data: FieldMapScreen | null; selected: string | null; onPick: (name: string) => void; searchTypes: (q: string) => Promise<PickOption[]>; onAdded: (name: string) => void; canWrite: boolean }) {
  const t = useTranslations('admin.customers')
  const [q, setQ] = useState('')
  const all = useMemo(() => data?.categorySummaries ?? [], [data])
  // A product type picked by search stays in the list even before it has any mapping.
  const list = useMemo(() => {
    const rows = channel === 'amazon' && selected && !all.some(c => c.name === selected) ? [{ name: selected, mapped: 0, total: null }, ...all] : all
    const term = q.trim().toLowerCase()
    return term ? rows.filter(c => c.name.toLowerCase().includes(term)) : rows
  }, [all, channel, selected, q])
  const amazon = channel === 'amazon'

  return (
    <nav aria-label={t('channels.fieldMap.rail.label')} className="flex max-h-56 min-h-0 shrink-0 flex-col gap-2 border-b border-border-default p-3 md:max-h-none md:w-64 md:border-b-0 md:border-e lg:w-72">
      {amazon ? (
        <SearchPick remote={searchTypes} onPick={o => onPick(o.value)} placeholder={t('channels.fieldMap.pickProductType')} />
      ) : (
        all.length > MANY && (
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground-muted" />
            <TextInput value={q} onChange={e => setQ(e.target.value)} placeholder={t('channels.fieldMap.rail.search')} aria-label={t('channels.fieldMap.rail.search')} className="ps-8" />
          </div>
        )
      )}
      {amazon && list.length > 0 && <p className="px-1 text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('channels.fieldMap.rail.inUse')}</p>}
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {list.map(c => {
          const on = c.name === selected
          const done = c.total != null && c.total > 0 && c.mapped >= c.total
          return (
            <li key={c.name}>
              <button
                type="button"
                aria-current={on || undefined}
                onClick={() => onPick(c.name)}
                className={`flex w-full items-center gap-2 rounded-lg border-s-2 px-2.5 py-1.5 text-start text-sm transition-colors max-md:min-h-control ${on ? 'border-accent-500 bg-accent-50 font-semibold text-accent-700 dark:text-accent-300' : 'border-transparent text-foreground-secondary hover:bg-surface-secondary hover:text-foreground'}`}
              >
                <span className="min-w-0 flex-1 truncate" title={c.name}>{c.name}</span>
                {c.total != null && c.total > 0 && (
                  <span className={`shrink-0 text-xs tabular-nums ${done ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'}`} title={t('channels.fieldMap.rail.coverageTitle', { mapped: formatNumber(c.mapped), total: formatNumber(c.total) })}>
                    {formatNumber(c.mapped)}/{formatNumber(c.total)}
                  </span>
                )}
              </button>
            </li>
          )
        })}
        {!list.length && !amazon && all.length > 0 && <li className="px-2 py-3 text-sm text-foreground-muted">{t('channels.fieldMap.rail.noMatch')}</li>}
      </ul>
      {!amazon && canWrite && <AddCategory channel={channel} onAdded={onAdded} />}
    </nav>
  )
}
