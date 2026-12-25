'use client'

import { useState } from 'react'
import { ArrowRight, Pause, Play } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { HOLD_REASONS, type HoldReason } from '@/lib/packing/types'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { gramsLabel, type BenchPayload } from './packing-api'

// i18n-keys: admin.packing.hold.reasons.*

interface Props {
  bench: BenchPayload
  busy: boolean
  nextNumber: string | null
  onHold: (reason: HoldReason, note: string) => void
  onRelease: () => void
  onSeal: () => void
  onNext: () => void
  /** Books in India, opens the tracking dialog abroad; left out, no button. */
  onBook?: () => void
}

export default function TallyBar({ bench, busy, nextNumber, onHold, onRelease, onSeal, onNext, onBook }: Props) {
  const t = useTranslations('admin.packing')
  const india = useStoreIsIndia()
  const [holdOpen, setHoldOpen] = useState(false)
  const [reason, setReason] = useState<HoldReason | null>(null)
  const [note, setNote] = useState('')
  const { tally, session, packages } = bench
  const open = session.status === 'packing'
  const weight = packages.reduce((a, p) => a + (p.weightGrams ?? 0), 0)
  const box = bench.boxes.find(b => b.id === packages[0]?.boxId)

  return (
    <div className="border-t border-border-default bg-surface-elevated">
      {holdOpen && open && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-default py-2 pe-[calc(1rem+var(--dock-offset,0px))] ps-4">
          {HOLD_REASONS.map(r => (
            <button key={r} type="button" onClick={() => setReason(r)} aria-pressed={reason === r} className={`h-control rounded-lg border px-3 text-sm ${reason === r ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}>
              {t(`hold.reasons.${r}`)}
            </button>
          ))}
          <input value={note} onChange={e => setNote(e.target.value)} placeholder={t('hold.note')} aria-label={t('hold.note')} className="h-control min-w-40 flex-1 rounded-lg border border-border-default bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40" />
          <button
            type="button"
            disabled={!reason || busy}
            onClick={() => {
              if (!reason) return
              onHold(reason, note)
              setHoldOpen(false)
              setReason(null)
              setNote('')
            }}
            className="inline-flex h-control items-center rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {t('hold.confirm')}
          </button>
        </div>
      )}
      {/* Its last button ends before the assistant's floating one (--dock-offset). */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 pe-[calc(1rem+var(--dock-offset,0px))] ps-4">
        <Stat label={t('tally.packed')} value={t('tally.packedOf', { packed: tally.packed, total: tally.total })} tone={tally.complete ? 'text-green-600' : undefined} />
        <Stat label={t('tally.box')} value={box?.name ?? '-'} />
        <Stat label={t('tally.weight')} value={weight ? gramsLabel(weight) : '-'} />
        {(tally.short > 0 || tally.damaged > 0) && <Stat label={t('tally.issues')} value={String(tally.short + tally.damaged)} tone="text-amber-600" />}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {session.status === 'on_hold' && (
            <>
              <span className="text-sm text-amber-700 dark:text-amber-400">{t('hold.banner', { reason: session.holdReason ? t(`hold.reasons.${session.holdReason}`) : '' })}</span>
              <button type="button" disabled={busy} onClick={onRelease} className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">
                <Play className="h-4 w-4" />
                {t('hold.release')}
              </button>
            </>
          )}
          {open && (
            <button type="button" disabled={busy} onClick={() => setHoldOpen(o => !o)} aria-expanded={holdOpen} className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">
              <Pause className="h-4 w-4" />
              {t('hold.button')}
            </button>
          )}
          {open && (
            <button type="button" disabled={busy} onClick={onSeal} className="inline-flex h-control items-center gap-2 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              {nextNumber ? t('tally.sealNext', { next: nextNumber }) : t('tally.seal')}
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {!open && session.status !== 'on_hold' && (
            <>
              {onBook && !packages.some(p => p.awbNumber) && !bench.order.awbNumber && (
                <button type="button" disabled={busy} onClick={onBook} className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">
                  {india ? t('dispatch.book') : t('dispatch.abroad.addTracking')}
                </button>
              )}
              <button type="button" onClick={onNext} className="inline-flex h-control items-center gap-2 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800">
                {nextNumber ? t('tally.next', { next: nextNumber }) : t('tally.close')}
                <ArrowRight className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-foreground-muted">{label}</p>
      <p className={`text-sm font-semibold ${tone ?? 'text-foreground'}`}>{value}</p>
    </div>
  )
}
