'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Settings2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { Badge, api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { FieldMapScreen } from '@/lib/channel-standard/field-maps/screen'
import type { ChannelField } from '@/lib/channel-standard/field-maps/maps'
import type { StandardChannel } from '@/lib/channel-standard/types'
import { ProductSearch, type PickedProduct } from './ConversionsPreview'
import FieldMapEditor, { labelOf, type PickOption } from './FieldMapEditor'
import FieldMapRail, { AddCategory } from './FieldMapRail'

const NAME: Record<StandardChannel, string> = { amazon: 'Amazon', flipkart: 'Flipkart', myntra: 'Myntra', ajio: 'AJIO' }
const WRITE_SCOPE: Record<StandardChannel, string> = { amazon: 'amazon:write', flipkart: 'flipkart:write', myntra: 'myntra:write', ajio: 'ajio:write' }
type Show = 'needed' | 'all'
type Origin = 'category' | 'store' | 'inherited' | 'default' | 'template' | 'none'

/** The settings icon on Listings & push: opens the field map. */
export function FieldMapButton({ channel }: { channel: StandardChannel }) {
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState(false)
  return (
    <>
      <IconButton icon={Settings2} label={t('channels.fieldMap.open', { channel: NAME[channel] })} onClick={() => setOpen(true)} />
      {open && <FieldMapDialog channel={channel} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Our fields on the left, the marketplace's on the right, per marketplace category (and optionally one of ours). */
export default function FieldMapDialog({ channel, onClose }: { channel: StandardChannel; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const canWrite = useCanWrite(WRITE_SCOPE[channel])
  const [cat, setCat] = useState<string | null>(null)
  const [scope, setScope] = useState('')
  const [sample, setSample] = useState<PickedProduct | null>(null)
  const [show, setShow] = useState<Show>('needed')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<FieldMapScreen | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    const qs = new URLSearchParams({ ...(cat ? { channelCategory: cat } : {}), ...(sample ? { productId: sample.id } : {}) })
    const r = await api<FieldMapScreen>(`/api/admin/channels/${channel}/field-maps?${qs}`)
    if (!r.ok) return setError(r.data.error || t('channels.fieldMap.loadFailed'))
    setData(r.data)
  }, [channel, cat, sample, t])
  useEffect(() => {
    load()
  }, [load])

  const searchTypes = useCallback(async (q: string): Promise<PickOption[]> => {
    const r = await api<{ productTypes: { name: string; displayName: string }[] }>(`/api/admin/channels/amazon/conversions?productTypes=${encodeURIComponent(q)}`)
    return r.ok ? (r.data.productTypes ?? []).map(p => ({ value: p.name, label: p.displayName || p.name, hint: p.name })) : []
  }, [])

  const rows = useMemo(() => {
    if (!data?.fields) return []
    const term = query.trim().toLowerCase()
    return data.fields
      .filter(f => f.mode !== 'standard')
      .filter(f => show === 'all' || f.required || f.conditional)
      .filter(f => !term || f.label.toLowerCase().includes(term) || f.name.toLowerCase().includes(term))
      .map(f => {
        const own = data.rows.find(r => r.field === f.name && (r.categoryId ?? '') === scope) ?? null
        const wide = scope ? data.rows.find(r => r.field === f.name && !r.categoryId) ?? null : null
        const def = data.defaults[f.name]
        const tmpl = data.templateColumns[f.name]
        const origin: Origin = own ? (scope ? 'category' : 'store') : wide ? 'inherited' : def ? 'default' : tmpl ? 'template' : 'none'
        const sources = own?.sources ?? wide?.sources ?? def ?? []
        const fixed = own?.fixed ?? wide?.fixed ?? null
        return { f, own, origin, sources, fixed, tmpl, suggested: data.suggestions[f.name] ?? [] }
      })
  }, [data, show, query, scope])

  const needed = (data?.fields ?? []).filter(f => f.mode === 'map' && f.required)
  const covered = needed.filter(f => rows.find(r => r.f.name === f.name && r.origin !== 'none')).length
  const standard = (data?.fields ?? []).filter(f => f.mode === 'standard').length
  const noCategories = !!data && channel !== 'amazon' && !data.categorySummaries.length
  const pickCategory = (name: string) => (setCat(name), setEditing(null))
  const ours = data?.ours ?? []
  const catOptions = (data?.ourCategories ?? []).map(c => ({ value: c.id, label: c.name }))

  return (
    <Dialog open onClose={onClose} size="full" title={t('channels.fieldMap.title', { channel: NAME[channel] })} description={t('channels.fieldMap.description', { channel: NAME[channel] })}>
      <div className="flex h-full min-h-0 flex-col md:flex-row">
        {!noCategories && <FieldMapRail channel={channel} data={data} selected={cat} onPick={pickCategory} searchTypes={searchTypes} onAdded={pickCategory} canWrite={canWrite} />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4">
        {cat && (
          <div className="flex flex-wrap items-center gap-2">
            <AdminSelect ariaLabel={t('channels.fieldMap.scope')} className="sm:w-64" value={scope} options={[{ value: '', label: t('channels.fieldMap.scopeAll') }, ...catOptions]} onChange={v => (setScope(v), setEditing(null))} />
            {sample ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-foreground-secondary">
                {t('channels.fieldMap.sampleOf', { name: sample.name })}
                <button type="button" className="text-xs text-accent-500 hover:underline" onClick={() => setSample(null)}>{t('channels.fieldMap.clearSample')}</button>
              </span>
            ) : (
              <ProductSearch channel={channel} onPick={setSample} placeholder={t('channels.fieldMap.pickSample')} />
            )}
          </div>
        )}

        {error ? (
          <ErrorState body={error} />
        ) : !data ? (
          <LoadingLines lines={6} />
        ) : noCategories ? (
          <EmptyState bare title={t('channels.fieldMap.rail.emptyTitle')} body={t('channels.fieldMap.rail.emptyBody', { channel: NAME[channel] })} actionNode={canWrite ? <AddCategory primary channel={channel} onAdded={pickCategory} /> : undefined} />
        ) : !cat ? (
          <EmptyState bare title={t('channels.fieldMap.pickFirst')} body={channel === 'amazon' ? t('channels.fieldMap.pickFirstAmazon') : t('channels.fieldMap.pickFirstTemplate')} />
        ) : !data.fields ? (
          <EmptyState bare title={t('channels.fieldMap.noFields')} body={channel === 'amazon' ? t('channels.fieldMap.noFieldsAmazon') : t('channels.fieldMap.noFieldsTemplate')} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl<Show> ariaLabel={t('channels.fieldMap.show')} value={show} onChange={setShow} options={[{ value: 'needed', label: t('channels.fieldMap.showNeeded') }, { value: 'all', label: t('channels.fieldMap.showAll') }]} />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('channels.fieldMap.filter')} aria-label={t('channels.fieldMap.filter')} className="h-control w-full rounded-lg border border-border-default bg-surface-elevated px-3 text-sm sm:w-56" />
              <span className="text-sm text-foreground-secondary">{t('channels.fieldMap.coverage', { covered: formatNumber(covered), total: formatNumber(needed.length) })}</span>
              {standard > 0 && <span className="text-xs text-foreground-muted">{t('channels.fieldMap.standardCount', { n: formatNumber(standard) })}</span>}
            </div>
            <div className="hidden grid-cols-2 gap-3 border-b border-border-default pb-1 text-xs font-medium uppercase tracking-wide text-foreground-muted md:grid">
              <span>{t('channels.fieldMap.ours')}</span>
              <span>{t('channels.fieldMap.theirs', { channel: NAME[channel] })}</span>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-border-default overflow-y-auto">
              {rows.map(r => (
                <li key={r.f.name} className="py-2">
                  <button type="button" onClick={() => setEditing(e => (e === r.f.name ? null : r.f.name))} className="grid max-md:items-center w-full gap-1 rounded-md px-1 py-1 max-md:min-h-control text-start hover:bg-surface-secondary md:grid-cols-2 md:gap-3" aria-expanded={editing === r.f.name}>
                    <span className="min-w-0 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-1 text-sm text-foreground">
                        {r.sources.map((k, i) => <span key={k} className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs">{i ? '> ' : ''}{labelOf(ours, k)}</span>)}
                        {r.fixed && <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs">{`"${r.fixed}"`}</span>}
                        {r.origin === 'template' && <span className="text-xs text-foreground-secondary">{t('channels.fieldMap.templateColumn', { source: r.tmpl })}</span>}
                        {r.origin === 'none' && <span className="text-xs text-foreground-muted">{t('channels.fieldMap.unmapped')}</span>}
                        <OriginBadge origin={r.origin} required={r.f.required} />
                      </span>
                      {r.origin === 'none' && r.suggested.length > 0 && <span className="block text-xs text-foreground-muted">{t('channels.fieldMap.suggested', { fields: r.suggested.map(k => labelOf(ours, k)).join(' > ') })}</span>}
                    </span>
                    <span className="min-w-0 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-foreground">
                        {r.f.label}
                        {r.f.required && <Badge tone="red">{t('channels.fieldMap.required')}</Badge>}
                        {r.f.conditional && <Badge tone="amber">{t('channels.fieldMap.conditional')}</Badge>}
                        {r.f.mode === 'complex' && <Badge tone="muted">{t('channels.fieldMap.complex')}</Badge>}
                      </span>
                      {r.f.name !== r.f.label && <span className="block truncate font-mono text-xs text-foreground-muted">{r.f.name}</span>}
                      {data.sample && r.origin !== 'template' && <SampleValue field={r.f} value={data.sample.values[r.f.name]} t={t} />}
                    </span>
                  </button>
                  {editing === r.f.name && r.f.mode === 'map' && (
                    <div className="mt-2">
                      <FieldMapEditor
                        key={`${r.f.name}:${scope}`}
                        channel={channel}
                        channelCategory={cat}
                        categoryId={scope || null}
                        field={r.f}
                        row={r.own}
                        start={r.sources.length ? r.sources : r.suggested}
                        ours={ours}
                        canWrite={canWrite}
                        onDone={changed => {
                          setEditing(null)
                          if (changed) load()
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
              {!rows.length && <li className="py-6 text-center text-sm text-foreground-muted">{t('channels.fieldMap.noneShown')}</li>}
            </ul>
          </>
        )}
        </div>
      </div>
    </Dialog>
  )
}

function OriginBadge({ origin, required }: { origin: Origin; required: boolean }) {
  const t = useTranslations('admin.customers')
  if (origin === 'none') return required ? <Badge tone="red">{t('channels.fieldMap.origin.none')}</Badge> : null
  // i18n-keys: admin.customers.channels.fieldMap.origin.*
  return <Badge tone={origin === 'default' || origin === 'template' ? 'muted' : 'green'}>{t(`channels.fieldMap.origin.${origin}`)}</Badge>
}

function SampleValue({ field, value, t }: { field: ChannelField; value: string | null | undefined; t: ReturnType<typeof useTranslations<'admin.customers'>> }) {
  if (field.mode !== 'map') return null
  return value ? (
    <span className="block truncate text-xs text-foreground-secondary" title={value}>{t('channels.fieldMap.example', { value })}</span>
  ) : (
    <span className="block text-xs text-red-600 dark:text-red-400">{t('channels.fieldMap.exampleBlank')}</span>
  )
}
