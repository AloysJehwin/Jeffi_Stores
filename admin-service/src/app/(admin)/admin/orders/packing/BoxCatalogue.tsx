'use client'

import { useCallback, useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import type { PackBox } from '@/lib/packing/types'
import { call } from './packing-api'

type Draft = { name: string; code: string; lengthCm: string; breadthCm: string; heightCm: string; tareGrams: string; maxWeightGrams: string }
const blank: Draft = { name: '', code: '', lengthCm: '', breadthCm: '', heightCm: '', tareGrams: '0', maxWeightGrams: '' }
const toDraft = (b: PackBox): Draft => ({ name: b.name, code: b.code ?? '', lengthCm: String(b.lengthCm), breadthCm: String(b.breadthCm), heightCm: String(b.heightCm), tareGrams: String(b.tareGrams), maxWeightGrams: b.maxWeightGrams ? String(b.maxWeightGrams) : '' })
const body = (d: Draft) => ({ name: d.name, code: d.code || null, lengthCm: Number(d.lengthCm), breadthCm: Number(d.breadthCm), heightCm: Number(d.heightCm), tareGrams: Number(d.tareGrams) || 0, maxWeightGrams: d.maxWeightGrams ? Number(d.maxWeightGrams) : null })
const field = 'h-control min-w-0 rounded-lg border border-border-default bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40'

/** The box catalogue, edited inline: one row per box, a blank row to add. */
export default function BoxCatalogue() {
  const t = useTranslations('admin.packing')
  const [boxes, setBoxes] = useState<PackBox[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [fresh, setFresh] = useState<Draft>(blank)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await call('/api/admin/packing/boxes')
      if (r.ok) {
        setBoxes(r.data.boxes)
        setDrafts(Object.fromEntries((r.data.boxes as PackBox[]).map(b => [b.id, toDraft(b)])))
      }
    } finally {
      setLoaded(true)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  async function send(url: string, method: string, json?: unknown) {
    setError('')
    const r = await call(url, { method, json })
    if (!r.ok) setError(r.error ?? t('errors.generic'))
    else await load()
    return r.ok
  }

  const cell = (d: Draft, set: (d: Draft) => void, k: keyof Draft, label: string, w = 'w-20') => (
    <input value={d[k]} onChange={e => set({ ...d, [k]: e.target.value })} aria-label={label} placeholder={label} className={`${field} ${w}`} inputMode={k === 'name' || k === 'code' ? undefined : 'decimal'} />
  )

  return (
    <Card title={t('catalogue.title')} hint={t('catalogue.hint')}>
      <ul className="space-y-2">
        {!loaded &&
          [0, 1, 2].map(i => (
            <li key={i} aria-hidden className="flex flex-wrap items-center gap-2">
              <Sk className="h-control w-40 rounded-lg" />
              {[0, 1, 2, 3].map(j => <Sk key={j} className="h-control w-20 rounded-lg" />)}
              <Sk className="h-control w-24 rounded-lg" />
              <Sk className="h-control w-16 rounded-lg" />
            </li>
          ))}
        {boxes.map(b => {
          const d = drafts[b.id] ?? toDraft(b)
          const set = (n: Draft) => setDrafts(p => ({ ...p, [b.id]: n }))
          return (
            <li key={b.id} className={`flex flex-wrap items-center gap-2 ${b.isActive ? '' : 'opacity-60'}`}>
              {cell(d, set, 'name', t('catalogue.name'), 'w-40')}
              {cell(d, set, 'lengthCm', t('catalogue.length'))}
              {cell(d, set, 'breadthCm', t('catalogue.breadth'))}
              {cell(d, set, 'heightCm', t('catalogue.height'))}
              {cell(d, set, 'tareGrams', t('catalogue.tare'))}
              {cell(d, set, 'maxWeightGrams', t('catalogue.max'), 'w-24')}
              <button type="button" onClick={() => send(`/api/admin/packing/boxes/${b.id}`, 'PATCH', body(d))} className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">{t('catalogue.save')}</button>
              <button type="button" onClick={() => send(`/api/admin/packing/boxes/${b.id}`, 'PATCH', { isActive: !b.isActive })} className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">{b.isActive ? t('catalogue.deactivate') : t('catalogue.activate')}</button>
              <button type="button" onClick={() => send(`/api/admin/packing/boxes/${b.id}`, 'DELETE')} aria-label={t('catalogue.delete')} className="inline-flex h-control aspect-square items-center justify-center rounded-lg border border-border-default text-foreground-muted hover:bg-surface-secondary">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          )
        })}
        <li className="flex flex-wrap items-center gap-2 border-t border-border-default pt-3">
          {cell(fresh, setFresh, 'name', t('catalogue.name'), 'w-40')}
          {cell(fresh, setFresh, 'lengthCm', t('catalogue.length'))}
          {cell(fresh, setFresh, 'breadthCm', t('catalogue.breadth'))}
          {cell(fresh, setFresh, 'heightCm', t('catalogue.height'))}
          {cell(fresh, setFresh, 'tareGrams', t('catalogue.tare'))}
          {cell(fresh, setFresh, 'maxWeightGrams', t('catalogue.max'), 'w-24')}
          <button type="button" onClick={async () => (await send('/api/admin/packing/boxes', 'POST', body(fresh))) && setFresh(blank)} className="inline-flex h-control items-center gap-1.5 rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600">
            <Plus className="h-4 w-4" />
            {t('catalogue.add')}
          </button>
        </li>
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </Card>
  )
}
