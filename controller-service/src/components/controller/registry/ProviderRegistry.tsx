'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, SlidersHorizontal, Trash2, Zap } from 'lucide-react'
import { api, Badge } from '@/components/admin/kit/core'
import { ConfirmDialog, Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/admin/kit/states'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { iconBtn } from '@/components/admin/providers/parts'
import {
  ADAPTER_LABEL, AI_CAPABILITIES, KIND_ADAPTERS, REGISTRY_URL,
  type ProviderKind, type RegistryPayload, type RegistryProviderView, type TestOutcome,
} from '@controller/lib/provider-registry/model'
import ProviderDialog from './ProviderDialog'
import { HealthBadge, KeysList } from './parts'

// Providers > Registry: every provider of one kind, coded or added here, in the order the platform tries them.
// Keys are never typed here: a row names the env var its key is read from and shows whether it is set.

type Filters = { status: 'all' | 'on' | 'off'; capability: string }
const NO_FILTERS: Filters = { status: 'all', capability: '' }

export default function ProviderRegistry({ kind, canWrite }: { kind: ProviderKind; canWrite: boolean }) {
  const t = useTranslations('controller.console')
  const [data, setData] = useState<RegistryPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [filterOpen, setFilterOpen] = useState(false)
  const [editing, setEditing] = useState<RegistryProviderView | 'new' | null>(null)
  const [removing, setRemoving] = useState<RegistryProviderView | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, TestOutcome>>({})

  const load = useCallback(async () => {
    const { ok, data: d } = await api<RegistryPayload>(`${REGISTRY_URL}?kind=${kind}`)
    if (ok) {
      setData(d)
      setError(null)
    } else setError(d.error || t('providers.registry.loadFailed'))
  }, [kind, t])

  useEffect(() => {
    void load()
  }, [load])

  const all = useMemo(() => data?.providers ?? [], [data])
  const filtered = !!query.trim() || filters.status !== 'all' || !!filters.capability
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter(p =>
      (!q || p.label.toLowerCase().includes(q) || p.slug.includes(q) || p.models.some(m => m.modelId.toLowerCase().includes(q))) &&
      (filters.status === 'all' || (filters.status === 'on') === p.enabled) &&
      (!filters.capability || (p.live?.capabilities ?? p.models.flatMap(m => m.capabilities) as string[]).includes(filters.capability))
    )
  }, [all, query, filters])

  const act = async (id: string, run: () => Promise<{ ok: boolean; data: any }>) => {
    setBusy(id)
    const r = await run()
    setBusy(null)
    if (!r.ok) setError(r.data?.error || t('providers.registry.saveFailed'))
    await load()
    return r
  }

  const toggle = (p: RegistryProviderView, enabled: boolean) => act(p.id, () => api(`${REGISTRY_URL}/${p.id}`, { method: 'PATCH', json: { enabled } }))
  const test = async (p: RegistryProviderView) => {
    const r = await act(p.id, () => api<TestOutcome>(`${REGISTRY_URL}/${p.id}/test`, { method: 'POST' }))
    setResults(prev => ({ ...prev, [p.id]: r.ok ? r.data : { ok: false, message: r.data?.error || t('providers.registry.testFailed') } }))
  }
  const move = (i: number, by: -1 | 1) => {
    const ids = all.map(p => p.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    void act(ids[i], () => api(`${REGISTRY_URL}/reorder`, { method: 'POST', json: { kind, ids } }))
  }

  const canAdd = canWrite && KIND_ADAPTERS[kind].length > 0
  const activeFilters = (filters.status !== 'all' ? 1 : 0) + (filters.capability ? 1 : 0)

  return (
    <div className="space-y-4">
      {kind === 'ai' && data && !data.gateway.reachable && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 max-md:rounded-xl max-md:p-4 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
          {t('providers.registry.gatewayDown')}
        </p>
      )}
      {kind === 'ai' && data?.gateway.error && (
        <p role="status" className="text-xs text-red-600 dark:text-red-400">{t('providers.registry.gatewayError', { error: data.gateway.error })}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <TextInput
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('providers.registry.search')}
          aria-label={t('providers.registry.search')}
          className="max-w-xs max-md:min-w-0 max-md:max-w-none max-md:flex-1"
        />
        <button type="button" className={`${iconBtn} relative max-md:hit-44 h-control w-8`} aria-label={t('providers.registry.filters')} title={t('providers.registry.filters')} onClick={() => setFilterOpen(true)}>
          <SlidersHorizontal className="h-4 w-4" />
          {activeFilters > 0 && <span className="absolute -end-1 -top-1 rounded-full bg-accent-500 px-1 text-[10px] text-white">{activeFilters}</span>}
        </button>
        <div className="flex-1 max-md:hidden" />
        {canAdd && (
          <FormButton type="button" icon={Plus} onClick={() => setEditing('new')}>
            {t('providers.registry.add')}
          </FormButton>
        )}
      </div>

      {error && <ErrorState bare title={error} />}
      {!data && !error && <TableSkeleton rows={4} cols={5} />}
      {data && !rows.length && <EmptyState bare title={filtered ? t('providers.registry.noMatch') : t('providers.registry.empty')} />}

      {data && rows.length > 0 && (
        <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
          {rows.map(p => {
            const i = all.indexOf(p)
            const caps = p.live?.capabilities ?? [...new Set(p.models.flatMap(m => m.capabilities))]
            const result = results[p.id]
            return (
              <li key={p.id} className={`flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center ${canWrite && !filtered ? 'max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto]' : ''}`}>
                {canWrite && !filtered && (
                  <div className="flex shrink-0 gap-0.5 lg:flex-col max-md:col-start-2 max-md:row-start-1 max-md:-mt-2.5">
                    <button type="button" className={`${iconBtn} max-md:h-control max-md:w-control`} aria-label={t('providers.registry.moveUp', { name: p.label })} disabled={i === 0 || !!busy} onClick={() => move(i, -1)}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className={`${iconBtn} max-md:h-control max-md:w-control`} aria-label={t('providers.registry.moveDown', { name: p.label })} disabled={i === all.length - 1 || !!busy} onClick={() => move(i, 1)}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1 max-md:col-start-1 max-md:row-start-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{p.label}</span>
                    <code dir="ltr" className="font-mono text-xs text-foreground-muted">{p.slug}</code>
                    <Badge tone={p.builtin ? 'blue' : 'muted'}>{p.builtin ? t('providers.registry.coded') : ADAPTER_LABEL[p.adapter] ?? p.adapter}</Badge>
                    <span className="text-xs text-foreground-muted">{t('providers.registry.priority', { n: p.priority })}</span>
                  </div>
                  {caps.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {caps.map(c => <Badge key={c}>{t(`providers.registry.caps.${c}`)}</Badge>)}
                    </div>
                  )}
                  {p.baseUrl && <p className="truncate font-mono text-xs text-foreground-muted" title={p.baseUrl}>{p.baseUrl}</p>}
                  <KeysList provider={p} />
                  {p.live?.invalid && <p className="text-xs text-red-600 dark:text-red-400">{t('providers.registry.skipped', { reason: p.live.invalid })}</p>}
                  {result && <p role="status" className={`text-xs ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{result.message}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-3 max-md:col-span-2">
                  <HealthBadge provider={p} />
                  <Toggle size="sm" checked={p.enabled} disabled={!canWrite || busy === p.id} ariaLabel={t('providers.registry.switch', { name: p.label })} onChange={v => void toggle(p, v)} />
                  {canWrite && (
                    <div className="flex items-center gap-0.5">
                      <button type="button" className={`${iconBtn} max-md:h-control max-md:w-control`} aria-label={t('providers.registry.test', { name: p.label })} title={t('providers.registry.testTitle')} disabled={busy === p.id} onClick={() => void test(p)}>
                        {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" className={`${iconBtn} max-md:h-control max-md:w-control`} aria-label={t('providers.registry.edit', { name: p.label })} onClick={() => setEditing(p)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {!p.builtin && (
                        <button type="button" className={`${iconBtn} max-md:h-control max-md:w-control`} aria-label={t('providers.registry.remove', { name: p.label })} onClick={() => setRemoving(p)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title={t('providers.registry.filters')}
        size="sm"
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setFilters(NO_FILTERS)}>{t('providers.registry.clearFilters')}</FormButton>
            <FormButton type="button" onClick={() => setFilterOpen(false)}>{t('providers.registry.done')}</FormButton>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label={t('providers.registry.statusFilter')}>
            <AdminSelect
              value={filters.status}
              onChange={v => setFilters(f => ({ ...f, status: v as Filters['status'] }))}
              options={(['all', 'on', 'off'] as const).map(v => ({ value: v, label: t(`providers.registry.status.${v}`) }))}
            />
          </FormField>
          {kind === 'ai' && (
            <FormField label={t('providers.registry.capabilityFilter')}>
              <AdminSelect
                value={filters.capability}
                onChange={v => setFilters(f => ({ ...f, capability: v }))}
                options={[{ value: '', label: t('providers.registry.anyCapability') }, ...AI_CAPABILITIES.map(c => ({ value: c, label: t(`providers.registry.caps.${c}`) }))]}
              />
            </FormField>
          )}
        </div>
      </Dialog>

      {editing && (
        <ProviderDialog
          kind={kind}
          provider={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      )}

      <ConfirmDialog
        open={!!removing}
        variant="danger"
        title={t('providers.registry.removeTitle', { name: removing?.label ?? '' })}
        message={t('providers.registry.removeMessage')}
        onClose={yes => {
          const p = removing
          setRemoving(null)
          if (yes && p) void act(p.id, () => api(`${REGISTRY_URL}/${p.id}`, { method: 'DELETE' }))
        }}
      />
    </div>
  )
}
