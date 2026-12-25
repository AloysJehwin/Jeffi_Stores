'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Cylinder, FolderOpen, Mail, Package, Pencil, Plus, Search, Shirt, Trash2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { signOf } from '@/components/admin/kit/format'
import AdminSelect from '@/components/admin/AdminSelect'
import { ConfirmDialog, Dialog, EmptyState, FormButton, FormField, NumberInput, TabAction, TabActionsPortal, TextInput, useActionToast } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import Toggle from '@/components/ui/Toggle'
import { PACK_KINDS, type PackBox, type PackKind } from '@/lib/packing/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { gramsLabel, call } from './packing-api'

// i18n-keys: admin.packing.packaging.kinds.*
const ICONS: Record<PackKind, LucideIcon> = { box: Box, poly: Shirt, tube: Cylinder, case: Package, envelope: Mail, other: FolderOpen }

type Draft = { name: string; code: string; kind: PackKind; lengthCm: string; breadthCm: string; heightCm: string; tareGrams: string; maxWeightGrams: string; cost: string; barcode: string }
const blank: Draft = { name: '', code: '', kind: 'box', lengthCm: '', breadthCm: '', heightCm: '', tareGrams: '0', maxWeightGrams: '', cost: '', barcode: '' }
const toDraft = (b: PackBox): Draft => ({
  name: b.name,
  code: b.code ?? '',
  kind: b.kind,
  lengthCm: String(b.lengthCm),
  breadthCm: String(b.breadthCm),
  heightCm: String(b.heightCm),
  tareGrams: String(b.tareGrams),
  maxWeightGrams: b.maxWeightGrams ? String(b.maxWeightGrams) : '',
  cost: b.cost == null ? '' : String(b.cost),
  barcode: b.barcode ?? '',
})
const payload = (d: Draft) => ({
  name: d.name.trim(),
  kind: d.kind,
  code: d.code.trim() || null,
  barcode: d.barcode.trim() || null,
  lengthCm: Number(d.lengthCm),
  breadthCm: Number(d.breadthCm),
  heightCm: Number(d.heightCm),
  tareGrams: Number(d.tareGrams) || 0,
  maxWeightGrams: d.maxWeightGrams ? Number(d.maxWeightGrams) : null,
  cost: d.cost === '' ? null : Number(d.cost),
})
const size = (b: PackBox) => `${b.lengthCm} x ${b.breadthCm} x ${b.heightCm} cm`

const chip = 'inline-flex h-control items-center gap-1.5 rounded-full border px-3 text-sm transition-colors'

/** The store's package types: boxes, poly covers, tubes, cases and envelopes that products pick from and the bench recommends. */
export default function PackagingView() {
  const t = useTranslations('admin.packing')
  const region = useStoreConfig().region
  const f = useStoreFormatters()
  const toast = useActionToast()
  const canWrite = useCanWrite('packing:write')
  const [boxes, setBoxes] = useState<PackBox[]>([])
  const [loaded, setLoaded] = useState(false)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<PackKind | 'all'>('all')
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<PackBox | null>(null)

  const load = useCallback(async () => {
    const r = await call('/api/admin/packing/boxes')
    if (r.ok) setBoxes(r.data.boxes)
    else toast.error(r.error ?? t('errors.generic'))
    setLoaded(true)
  }, [t, toast])
  useEffect(() => {
    load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: boxes.length }
    for (const b of boxes) c[b.kind] = (c[b.kind] ?? 0) + 1
    return c
  }, [boxes])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return boxes.filter(b => (kind === 'all' || b.kind === kind) && (!needle || `${b.name} ${b.code ?? ''} ${b.barcode ?? ''}`.toLowerCase().includes(needle)))
  }, [boxes, q, kind])

  async function save() {
    if (!editing) return
    setSaving(true)
    const r = editing.id
      ? await call(`/api/admin/packing/boxes/${editing.id}`, { method: 'PATCH', json: payload(editing.draft) })
      : await call('/api/admin/packing/boxes', { method: 'POST', json: payload(editing.draft) })
    setSaving(false)
    toast.result({ ok: r.ok, error: r.error ?? undefined }, { success: t(editing.id ? 'packaging.toast.updated' : 'packaging.toast.added'), error: r.error ?? t('errors.generic') })
    if (r.ok) {
      setEditing(null)
      await load()
    }
  }

  async function setActive(b: PackBox, isActive: boolean) {
    setBoxes(p => p.map(x => (x.id === b.id ? { ...x, isActive } : x)))
    const r = await call(`/api/admin/packing/boxes/${b.id}`, { method: 'PATCH', json: { isActive } })
    toast.result({ ok: r.ok, error: r.error ?? undefined }, { success: t(isActive ? 'packaging.toast.on' : 'packaging.toast.off'), error: r.error ?? t('errors.generic') })
    if (!r.ok) await load()
  }

  async function remove(b: PackBox) {
    const r = await call(`/api/admin/packing/boxes/${b.id}`, { method: 'DELETE' })
    if (r.ok && r.data.result === 'deactivated') toast.info(t('packaging.toast.kept', { name: b.name }))
    else toast.result({ ok: r.ok, error: r.error ?? undefined }, { success: t('packaging.toast.deleted', { name: b.name }), error: r.error ?? t('errors.generic') })
    if (r.ok) await load()
  }

  const draft = editing?.draft ?? blank
  const set = (k: keyof Draft) => (v: string) => setEditing(e => (e ? { ...e, draft: { ...e.draft, [k]: v } } : e))
  const valid = draft.name.trim() && Number(draft.lengthCm) > 0 && Number(draft.breadthCm) > 0 && Number(draft.heightCm) > 0
  const num = (k: keyof Draft, label: string, hint?: string) => (
    <FormField label={label} htmlFor={`pk-${k}`} hint={hint}>
      <NumberInput id={`pk-${k}`} min={0} step="any" value={draft[k]} onChange={e => set(k)(e.target.value)} />
    </FormField>
  )

  return (
    <div className="space-y-4">
      {canWrite && (
        <TabActionsPortal>
          <TabAction onClick={() => setEditing({ id: null, draft: blank })} icon={<Plus className="h-4 w-4" />} label={t('packaging.add')} />
        </TabActionsPortal>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <TextInput type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('packaging.search')} aria-label={t('packaging.search')} className="ps-9" />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('packaging.filter')}>
          {(['all', ...PACK_KINDS] as const).map(k => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`${chip} ${kind === k ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}>
              {k === 'all' ? t('packaging.all') : t(`packaging.kinds.${k}`)}
              <span className="text-xs tabular-nums text-foreground-muted">{counts[k] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {!loaded ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-busy="true" aria-label={t('packaging.loading')}>
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} className="flex items-start gap-3 rounded-xl border border-border-default bg-surface-elevated p-4">
              <Sk className="h-10 w-10 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-2">
                <Sk className="h-4 w-2/3" />
                <Sk className="h-3 w-1/3" />
                <Sk className="h-3 w-3/4" />
              </div>
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState title={boxes.length === 0 ? t('packaging.emptyTitle') : t('packaging.noMatch')} body={boxes.length === 0 ? t('packaging.emptyBody') : undefined} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map(b => {
            const Icon = ICONS[b.kind] ?? Box
            return (
              <li key={b.id} className={`rounded-xl border border-border-default bg-surface-elevated p-4 ${b.isActive ? '' : 'opacity-70'}`}>
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-foreground-secondary">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">{b.name}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-foreground-muted">
                      <span>{t(`packaging.kinds.${b.kind}`)}</span>
                      {b.code && <span className="font-mono">{b.code}</span>}
                    </p>
                  </div>
                  <Toggle size="sm" checked={b.isActive} disabled={!canWrite} ariaLabel={t('packaging.active', { name: b.name })} onChange={v => setActive(b, v)} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div className="col-span-2">
                    <dt className="text-foreground-muted">{t('packaging.inner')}</dt>
                    <dd className="font-medium tabular-nums text-foreground">{size(b)}</dd>
                  </div>
                  <div>
                    <dt className="text-foreground-muted">{t('packaging.maxWeight')}</dt>
                    <dd className="tabular-nums text-foreground">{b.maxWeightGrams ? gramsLabel(b.maxWeightGrams) : '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-foreground-muted">{t('packaging.tare')}</dt>
                    <dd className="tabular-nums text-foreground">{b.tareGrams ? gramsLabel(b.tareGrams) : '-'}</dd>
                  </div>
                  <div>
                    <dt className="text-foreground-muted">{t('packaging.cost')}</dt>
                    <dd className="tabular-nums text-foreground">{b.cost == null ? '-' : region?.isIndia === false ? f.money(b.cost) : `Rs ${b.cost}`}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-default pt-3">
                  <span className="text-xs text-foreground-muted">{t('packaging.usedBy', { count: b.productCount ?? 0 })}</span>
                  {canWrite && (
                    <span className="flex gap-1.5">
                      <button type="button" onClick={() => setEditing({ id: b.id, draft: toDraft(b) })} aria-label={t('packaging.edit', { name: b.name })} title={t('packaging.edit', { name: b.name })} className="inline-flex h-control aspect-square items-center justify-center rounded-lg border border-border-default text-foreground-muted hover:bg-surface-secondary hover:text-foreground">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => setRemoving(b)} aria-label={t('packaging.delete', { name: b.name })} title={t('packaging.delete', { name: b.name })} className="inline-flex h-control aspect-square items-center justify-center rounded-lg border border-border-default text-foreground-muted hover:bg-surface-secondary hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog
        open={!!editing}
        onClose={() => !saving && setEditing(null)}
        title={editing?.id ? t('packaging.editTitle') : t('packaging.addTitle')}
        description={t('packaging.formHint')}
        footer={
          <>
            <button type="button" onClick={() => setEditing(null)} className="control-md font-medium text-foreground-secondary hover:text-foreground">
              {t('packaging.cancel')}
            </button>
            <FormButton type="button" onClick={save} disabled={!valid} pending={saving}>
              {t('packaging.save')}
            </FormButton>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t('packaging.name')} htmlFor="pk-name" required span={2}>
            <TextInput id="pk-name" value={draft.name} onChange={e => set('name')(e.target.value)} autoFocus />
          </FormField>
          <FormField label={t('packaging.code')} htmlFor="pk-code" hint={t('packaging.codeHint')}>
            <TextInput id="pk-code" value={draft.code} onChange={e => set('code')(e.target.value)} className="font-mono" />
          </FormField>
          <FormField label={t('packaging.kind')} htmlFor="pk-kind">
            <AdminSelect id="pk-kind" ariaLabel={t('packaging.kind')} value={draft.kind} onChange={set('kind')} options={PACK_KINDS.map(k => ({ value: k, label: t(`packaging.kinds.${k}`) }))} />
          </FormField>
          {num('lengthCm', t('packaging.length'))}
          {num('breadthCm', t('packaging.breadth'))}
          {num('heightCm', t('packaging.height'))}
          {num('tareGrams', t('packaging.tareG'), t('packaging.tareHint'))}
          {num('maxWeightGrams', t('packaging.maxG'))}
          {num('cost', region?.isIndia === false ? `${t('packaging.cost')} (${signOf(region.currency).trim()})` : t('packaging.costRs'))}
          <FormField label={t('packaging.barcode')} htmlFor="pk-barcode" span={2}>
            <TextInput id="pk-barcode" value={draft.barcode} onChange={e => set('barcode')(e.target.value)} className="font-mono" />
          </FormField>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!removing}
        variant="danger"
        title={t('packaging.deleteTitle')}
        message={t('packaging.deleteBody', { name: removing?.name ?? '', count: removing?.productCount ?? 0 })}
        onClose={ok => {
          const b = removing
          setRemoving(null)
          if (ok && b) remove(b)
        }}
      />
    </div>
  )
}
