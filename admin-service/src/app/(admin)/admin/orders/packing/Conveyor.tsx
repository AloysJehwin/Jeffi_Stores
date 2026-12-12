'use client'

import { useTranslations } from 'next-intl'
import type { DispatchRow } from '@/lib/packing/dispatch'

/** Parcels riding toward the SCAN gate. CSS only; stands still for reduced motion. */
export default function Conveyor({ rows }: { rows: DispatchRow[] }) {
  const t = useTranslations('admin.packing')
  const parcels = rows.filter(r => r.stage === 'packed' || r.stage === 'labelled').slice(0, 8)
  return (
    <div className="relative h-32 overflow-hidden rounded-xl bg-zinc-900" aria-label={t('dispatch.conveyor')}>
      <style>{`@keyframes pk-belt{from{transform:translateX(-50%)}to{transform:translateX(0)}}@media (prefers-reduced-motion:reduce){.pk-belt{animation:none!important}}`}</style>
      {parcels.length === 0 ? (
        <p className="flex h-full items-center justify-center text-sm text-zinc-400">{t('dispatch.beltEmpty')}</p>
      ) : (
        <div className="pk-belt flex h-full w-max items-center gap-5 px-4" style={{ animation: `pk-belt ${Math.max(18, parcels.length * 6)}s linear infinite` }}>
          {[...parcels, ...parcels].map((p, i) => (
            <div key={`${p.sessionId}-${i}`} className="relative flex h-20 w-32 shrink-0 items-end rounded-md bg-[#c9a06a] p-1.5 shadow">
              <div className="absolute inset-x-0 top-3 h-2 bg-[#b88e57]" />
              <div className="w-full rounded-sm bg-white px-1.5 py-1">
                <p className="truncate text-[10px] font-semibold text-zinc-900">{p.orderNumber}</p>
                <div aria-hidden className="mt-0.5 h-3 w-full" style={{ background: 'repeating-linear-gradient(90deg,#18181b 0 2px,transparent 2px 4px,#18181b 4px 5px,transparent 5px 8px)' }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="absolute inset-y-2 right-[22%] flex w-16 flex-col items-center justify-between rounded-xl border border-zinc-600 bg-zinc-800 py-2 shadow-lg">
        <span className="text-[10px] font-semibold tracking-widest text-zinc-300">{t('dispatch.gate')}</span>
        <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
      </div>
    </div>
  )
}
