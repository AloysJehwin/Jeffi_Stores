'use client'

import { useEffect, useMemo, useState } from 'react'
import { Download, Printer, Tags } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { LABEL_SIZES, findLabelSpec } from '@/lib/documents/label-sizes'
import { MAX_UNIT_LABELS, itemLabels, labelCount, quantityText, type ItemLabelMode } from '@/lib/packing/labels'
import { packingUrl, type BenchPayload } from './packing-api'

const KEY = 'packing.labels'
const SIZES = LABEL_SIZES.filter(s => s.size !== 'shelf-card')
type Prefs = { size: string; mode: ItemLabelMode; sheet: boolean }
const DEFAULTS: Prefs = { size: '30x50', mode: 'line', sheet: false }

const linkCls = 'inline-flex h-9 max-md:h-control flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors'

/** Labels for the order's lines: one per line by default, or one per unit, at any label size. */
export default function LabelsPanel({ bench }: { bench: BenchPayload }) {
  const t = useTranslations('admin.packing')
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS)
  const [off, setOff] = useState<Set<string>>(new Set())

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null')
      if (saved) setPrefs({ ...DEFAULTS, ...saved, size: findLabelSpec(saved.size) && saved.size !== 'shelf-card' ? saved.size : DEFAULTS.size })
    } catch {}
  }, [])
  useEffect(() => setOff(new Set()), [bench.session.id])

  function set(p: Partial<Prefs>) {
    setPrefs(cur => {
      const next = { ...cur, ...p }
      window.localStorage.setItem(KEY, JSON.stringify(next))
      return next
    })
  }

  const chosen = bench.items.filter(i => !off.has(i.id))
  const count = chosen.reduce((a, i) => a + labelCount(i, prefs.mode), 0)
  const sample = useMemo(() => itemLabels(chosen.slice(0, 1), bench.order.orderNumber, prefs.mode)[0], [chosen, bench.order.orderNumber, prefs.mode])
  const spec = findLabelSpec(prefs.size) ?? SIZES[0]

  const url = (download: boolean) => {
    const q = new URLSearchParams({ size: prefs.size, mode: prefs.mode })
    if (prefs.sheet) q.set('sheet', '1')
    if (off.size) q.set('items', chosen.map(i => i.id).join(','))
    if (download) q.set('download', '1')
    return `${packingUrl.session(bench.session.id)}/labels?${q}`
  }

  return (
    <section aria-labelledby="bench-labels" className="space-y-3 rounded-xl border border-border-default bg-surface p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="bench-labels" className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Tags className="h-4 w-4 text-foreground-muted" />
            {t('labels.title')}
          </h3>
          <p className="mt-0.5 text-xs text-foreground-muted">{t('labels.hint')}</p>
        </div>
        <span className="shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-medium tabular-nums text-foreground-secondary">{t('labels.count', { count })}</span>
      </div>

      <div role="radiogroup" aria-label={t('labels.mode')} className="grid grid-cols-2 gap-1 rounded-lg bg-surface-secondary p-1">
        {(['line', 'unit'] as const).map(m => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={prefs.mode === m}
            onClick={() => set({ mode: m })}
            className={`h-control rounded-md text-xs font-medium transition-colors ${prefs.mode === m ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}
          >
            {t(m === 'line' ? 'labels.perLine' : 'labels.perUnit')}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <AdminSelect ariaLabel={t('labels.size')} value={prefs.size} onChange={v => set({ size: v })} options={SIZES.map(s => ({ value: s.size, label: s.label }))} />
        <Toggle size="sm" checked={prefs.sheet} onChange={v => set({ sheet: v })} label={t('labels.sheet')} />
      </div>

      <ul className="divide-y divide-border-default rounded-lg border border-border-default">
        {bench.items.map(it => {
          const on = !off.has(it.id)
          const n = labelCount(it, prefs.mode)
          return (
            <li key={it.id}>
              <label className="flex cursor-pointer items-center gap-2.5 px-2.5 py-2">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => setOff(s => {
                    const next = new Set(s)
                    if (on) next.add(it.id)
                    else next.delete(it.id)
                    return next
                  })}
                  aria-label={t('labels.pick', { name: it.name })}
                  className="h-4 w-4 shrink-0 cursor-pointer rounded border-border-default accent-accent-500"
                />
                <span className={`min-w-0 flex-1 truncate text-sm ${on ? 'text-foreground' : 'text-foreground-muted line-through'}`} title={it.name}>{it.name}</span>
                <span className="shrink-0 font-mono text-xs text-foreground-secondary">{quantityText(it.qty, it.unit)}</span>
                {prefs.mode === 'unit' && on && <span className="shrink-0 text-xs tabular-nums text-foreground-muted">{t('labels.times', { count: n })}</span>}
              </label>
            </li>
          )
        })}
      </ul>
      {prefs.mode === 'unit' && chosen.some(i => i.qty > MAX_UNIT_LABELS) && <p className="text-xs text-amber-700 dark:text-amber-400">{t('labels.capped', { max: MAX_UNIT_LABELS })}</p>}

      {sample && (
        <figure className="flex flex-col items-center gap-1.5 rounded-lg bg-surface-secondary p-3">
          <div className="w-full max-w-[13rem] overflow-hidden rounded-md border border-border-default bg-white p-2 text-zinc-900 shadow-sm" style={{ aspectRatio: `${spec.widthMm} / ${spec.heightMm}` }} aria-hidden>
            <p className="truncate text-[11px] font-semibold leading-tight">{sample.productName}</p>
            {sample.variantName && <p className="truncate text-[10px] leading-tight text-zinc-600">{sample.variantName}</p>}
            <p className="mt-0.5 text-[11px] font-bold leading-tight">QTY: {sample.quantity}</p>
            {sample.unitOf && <p className="text-[10px] leading-tight">UNIT {sample.unitOf}</p>}
            <p className="truncate text-[10px] leading-tight text-zinc-600">ORDER: {sample.orderNumber}</p>
            <div className="mt-1 h-3 w-3/4 bg-[repeating-linear-gradient(90deg,#18181b_0_1px,transparent_1px_3px,#18181b_3px_5px,transparent_5px_6px)]" />
          </div>
          <figcaption className="text-[11px] text-foreground-muted">{t('labels.preview', { size: spec.label })}</figcaption>
        </figure>
      )}

      <div className="flex gap-2">
        <a href={count ? url(false) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!count} className={`${linkCls} bg-accent-500 text-white hover:bg-accent-600 ${count ? '' : 'pointer-events-none opacity-50'}`}>
          <Printer className="h-4 w-4" />
          {t('labels.print')}
        </a>
        <a href={count ? url(true) : undefined} aria-disabled={!count} className={`${linkCls} border border-border-default text-foreground-secondary hover:bg-surface-secondary ${count ? '' : 'pointer-events-none opacity-50'}`}>
          <Download className="h-4 w-4" />
          {t('labels.download')}
        </a>
      </div>
    </section>
  )
}
