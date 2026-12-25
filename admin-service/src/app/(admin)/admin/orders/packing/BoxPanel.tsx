'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Receipt, Tag } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { expectedWeightGrams, recommendBox } from '@/lib/packing/logic'
import type { PackBox } from '@/lib/packing/types'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import BoxPicker from './BoxPicker'
import PackagesList from './PackagesList'
import PhotoCapture from './PhotoCapture'
import { printUrl, type BenchPayload, type PackageInput } from './packing-api'

interface Props {
  bench: BenchPayload
  locked: boolean
  onSave: (pkgs: PackageInput[]) => Promise<void>
  onPhoto: (file: File, packageId: string | null) => Promise<void>
}

const linkCls = 'inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary'

export default function BoxPanel({ bench, locked, onSave, onPhoto }: Props) {
  const t = useTranslations('admin.packing')
  const india = useStoreIsIndia()
  const [cur, setCur] = useState(0)
  const pkgs: PackageInput[] = useMemo(() => bench.packages.map(p => ({ id: p.id, boxId: p.boxId, lengthCm: p.lengthCm, breadthCm: p.breadthCm, heightCm: p.heightCm, weightGrams: p.weightGrams, awbNumber: p.awbNumber, items: p.items })), [bench.packages])
  useEffect(() => setCur(c => Math.min(c, Math.max(0, bench.packages.length - 1))), [bench.packages.length])
  const row = bench.packages[cur]
  const box = bench.boxes.find(b => b.id === row?.boxId) ?? null

  const sized = bench.items.map(i => ({ ...i, qty: bench.tally.lines.find(l => l.itemId === i.id)?.packed || i.qty }))
  const rec = recommendBox(sized, bench.boxes)
  const suggested = rec?.box ?? null
  const expected = expectedWeightGrams(bench.items, bench.tally, box)
  const awb = bench.order.awbNumber || bench.packages.find(p => p.awbNumber)?.awbNumber || null

  const patch = (i: number, p: Partial<PackageInput>) => (pkgs.length ? pkgs.map((x, k) => (k === i ? { ...x, ...p } : x)) : [{ ...p }])
  function pickBox(b: PackBox) {
    onSave(patch(cur, { boxId: b.id, lengthCm: b.lengthCm, breadthCm: b.breadthCm, heightCm: b.heightCm }))
  }

  // An empty package gets the recommended box once; a later choice by the packer is never overwritten.
  const preselected = useRef(new Set<string>())
  useEffect(() => {
    const key = `${bench.session.id}:${cur}`
    if (locked || row?.boxId || !suggested || preselected.current.has(key)) return
    preselected.current.add(key)
    pickBox(suggested)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside className="space-y-4 rounded-xl border border-border-default bg-surface p-3">
      <BoxPicker boxes={bench.boxes} suggestedId={suggested?.id ?? null} suggestedReason={rec?.reason ?? null} selectedId={row?.boxId ?? null} weightGrams={row?.weightGrams ?? null} expectedGrams={expected} locked={locked} onBox={pickBox} onWeight={g => onSave(patch(cur, { weightGrams: g }))} />
      <PackagesList
        packages={bench.packages}
        current={cur}
        onCurrent={setCur}
        onAdd={() => {
          onSave([...pkgs, {}])
          setCur(pkgs.length)
        }}
        onRemove={i => onSave(pkgs.filter((_, k) => k !== i))}
        items={bench.items}
        tally={bench.tally}
        locked={locked}
        onAssign={(i, itemId, qty) => {
          const rest = (pkgs[i]?.items ?? []).filter(x => x.orderItemId !== itemId)
          onSave(patch(i, { items: qty > 0 ? [...rest, { orderItemId: itemId, qty }] : rest }))
        }}
      />
      <PhotoCapture photos={bench.photos} locked={bench.session.status === 'cancelled'} onUpload={f => onPhoto(f, row?.id ?? null)} />
      <div className="flex flex-wrap gap-2">
        <a href={printUrl.slip(bench.order.id)} target="_blank" rel="noopener noreferrer" className={linkCls}>
          <FileText className="h-4 w-4" />
          {t('print.slip')}
        </a>
        <a href={printUrl.invoice(bench.order.id)} target="_blank" rel="noopener noreferrer" className={linkCls}>
          <Receipt className="h-4 w-4" />
          {t('print.invoice')}
        </a>
        {awb && india && !bench.order.ownCarrier && (
          <a href={printUrl.label(bench.order.id)} target="_blank" rel="noopener noreferrer" className={linkCls}>
            <Tag className="h-4 w-4" />
            {t('print.label')}
          </a>
        )}
      </div>
    </aside>
  )
}
