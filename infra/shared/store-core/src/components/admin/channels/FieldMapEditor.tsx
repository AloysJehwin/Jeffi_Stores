'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import Popover from '@/components/ui/Popover'
import { api, inputCls } from '@/components/admin/kit/core'
import { FormButton, TextInput } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import type { OurField } from '@/lib/channel-standard/field-maps/fields'
import type { ChannelField, StoredRow } from '@/lib/channel-standard/field-maps/maps'
import type { StandardChannel } from '@/lib/channel-standard/types'

export interface PickOption {
  value: string
  label: string
  hint?: string
}

/** A search box with the matches in an attached dropdown; `remote` searches the server instead of `options`. */
export function SearchPick({ options, remote, onPick, placeholder, className = 'w-full' }: { options?: PickOption[]; remote?: (q: string) => Promise<PickOption[]>; onPick: (o: PickOption) => void; placeholder: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<PickOption[]>([])
  useEffect(() => {
    if (!remote) return
    const term = q.trim()
    if (term.length < 2) return setFound([])
    let gone = false
    const id = setTimeout(async () => {
      const r = await remote(term).catch(() => [])
      if (!gone) setFound(r)
    }, 250)
    return () => {
      gone = true
      clearTimeout(id)
    }
  }, [q, remote])
  const list = useMemo(() => {
    if (remote) return found
    const term = q.trim().toLowerCase()
    return (options ?? []).filter(o => !term || o.label.toLowerCase().includes(term) || o.value.toLowerCase().includes(term)).slice(0, 60)
  }, [remote, found, options, q])
  return (
    <div ref={box} className={className}>
      <input
        value={q}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={inputCls}
      />
      <Popover as="ul" open={open && list.length > 0} anchor={box} placement="bottom-start" sameWidth zIndex={1100} onDismiss={() => setOpen(false)} className="max-h-64 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
        {list.map(o => (
          <li key={o.value}>
            <button
              type="button"
              onClick={() => {
                onPick(o)
                setQ('')
                setOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-start text-sm hover:bg-surface-secondary max-md:min-h-11"
            >
              <span className="min-w-0 flex-1 truncate text-foreground" title={o.label}>{o.label}</span>
              {o.hint && <span className="shrink-0 truncate font-mono text-xs text-foreground-muted">{o.hint}</span>}
            </button>
          </li>
        ))}
      </Popover>
    </div>
  )
}

export const labelOf = (ours: OurField[], key: string) => ours.find(o => o.key === key)?.label ?? key

export interface EditorProps {
  channel: StandardChannel
  channelCategory: string
  categoryId: string | null
  field: ChannelField
  /** The store's row at this scope, if any. */
  row: StoredRow | null
  /** What the field gets now (inherited, default or suggested), to start from. */
  start: string[]
  ours: OurField[]
  canWrite: boolean
  onDone: (changed: boolean) => void
}

/** One marketplace field: the chain of our fields (first non-blank wins), a fixed default and value translations. */
export default function FieldMapEditor({ channel, channelCategory, categoryId, field, row, start, ours, canWrite, onDone }: EditorProps) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [sources, setSources] = useState<string[]>(row?.sources ?? start)
  const [fixed, setFixed] = useState(row?.fixed ?? '')
  const [pairs, setPairs] = useState<{ from: string; to: string }[]>(Object.entries(row?.translations ?? {}).map(([from, to]) => ({ from, to })))
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null)
  const base = `/api/admin/channels/${channel}/field-maps`
  const options = useMemo(() => ours.filter(o => !sources.includes(o.key)).map(o => ({ value: o.key, label: o.label, hint: o.group })), [ours, sources])
  const channelOptions = (field.options ?? []).map(o => ({ value: o, label: o }))

  const save = async () => {
    setBusy('save')
    const translations = Object.fromEntries(pairs.filter(p => p.from.trim() && p.to.trim()).map(p => [p.from.trim(), p.to.trim()]))
    const r = await api(base, { method: 'PUT', json: { channelCategory, categoryId, field: field.name, sources, fixed: fixed.trim() || null, translations } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('channels.fieldMap.saveFailed'))
    toast.success(t('channels.fieldMap.saved', { field: field.label }))
    onDone(true)
  }
  const reset = async () => {
    setBusy('reset')
    const qs = new URLSearchParams({ channelCategory, field: field.name, ...(categoryId ? { categoryId } : {}) })
    const r = await api(`${base}?${qs}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('channels.fieldMap.saveFailed'))
    onDone(true)
  }
  const move = (i: number, d: -1 | 1) =>
    setSources(s => {
      const n = [...s]
      const j = i + d
      if (j < 0 || j >= n.length) return s
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })

  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-surface-secondary/40 p-3">
      {field.description && <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">{field.description}</p>}
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-foreground">{t('channels.fieldMap.sources')}</p>
        <p className="text-xs text-foreground-muted">{t('channels.fieldMap.sourcesHint')}</p>
        <ol className="flex flex-wrap items-center gap-1.5">
          {sources.map((k, i) => (
            <li key={k} className="inline-flex items-center gap-1 rounded-full border border-border-default bg-surface-elevated py-0.5 ps-2.5 pe-1 text-xs text-foreground">
              <button type="button" className="hover:text-accent-500" title={t('channels.fieldMap.moveFirst')} onClick={() => move(i, -1)} disabled={!canWrite || i === 0}>
                {i + 1}. {labelOf(ours, k)}
              </button>
              {canWrite && <IconButton size="sm" icon={X} label={t('channels.fieldMap.removeSource', { field: labelOf(ours, k) })} onClick={() => setSources(s => s.filter(x => x !== k))} />}
            </li>
          ))}
          {!sources.length && <li className="text-xs text-foreground-muted">{t('channels.fieldMap.noSources')}</li>}
        </ol>
        {canWrite && sources.length < 8 && <SearchPick options={options} onPick={o => setSources(s => [...s, o.value])} placeholder={t('channels.fieldMap.addSource')} className="w-full sm:w-80" />}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{t('channels.fieldMap.fixed')}</p>
          {channelOptions.length ? (
            <AdminSelect ariaLabel={t('channels.fieldMap.fixed')} value={fixed} placeholder={t('channels.fieldMap.fixedNone')} options={[{ value: '', label: t('channels.fieldMap.fixedNone') }, ...channelOptions]} onChange={setFixed} disabled={!canWrite} />
          ) : (
            <TextInput value={fixed} onChange={e => setFixed(e.target.value)} placeholder={t('channels.fieldMap.fixedNone')} aria-label={t('channels.fieldMap.fixed')} disabled={!canWrite} />
          )}
          <p className="text-xs text-foreground-muted">{t('channels.fieldMap.fixedHint')}</p>
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{t('channels.fieldMap.translate')}</p>
          {pairs.map((p, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <TextInput value={p.from} onChange={e => setPairs(ps => ps.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} placeholder={t('channels.fieldMap.ourValue')} aria-label={t('channels.fieldMap.ourValue')} disabled={!canWrite} />
              <span className="text-foreground-muted" aria-hidden>→</span>
              {channelOptions.length ? (
                <AdminSelect ariaLabel={t('channels.fieldMap.theirValue')} value={p.to} placeholder={t('channels.fieldMap.theirValue')} options={channelOptions} onChange={v => setPairs(ps => ps.map((x, j) => (j === i ? { ...x, to: v } : x)))} disabled={!canWrite} />
              ) : (
                <TextInput value={p.to} onChange={e => setPairs(ps => ps.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} placeholder={t('channels.fieldMap.theirValue')} aria-label={t('channels.fieldMap.theirValue')} disabled={!canWrite} />
              )}
              {canWrite && <IconButton size="sm" icon={X} label={t('channels.fieldMap.removePair')} onClick={() => setPairs(ps => ps.filter((_, j) => j !== i))} />}
            </div>
          ))}
          {canWrite && <IconButton size="sm" icon={Plus} label={t('channels.fieldMap.addPair')} onClick={() => setPairs(ps => [...ps, { from: '', to: '' }])} />}
          <p className="text-xs text-foreground-muted">{field.strict ? t('channels.fieldMap.translateStrict') : t('channels.fieldMap.translateHint')}</p>
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {canWrite && row && (
          <FormButton type="button" variant="secondary" pending={busy === 'reset'} onClick={reset}>
            {t('channels.fieldMap.reset')}
          </FormButton>
        )}
        <FormButton type="button" variant="secondary" onClick={() => onDone(false)}>
          {t('channels.fieldMap.cancel')}
        </FormButton>
        {canWrite && (
          <FormButton type="button" pending={busy === 'save'} disabled={!sources.length && !fixed.trim()} onClick={save}>
            {t('channels.fieldMap.save')}
          </FormButton>
        )}
      </div>
    </div>
  )
}
