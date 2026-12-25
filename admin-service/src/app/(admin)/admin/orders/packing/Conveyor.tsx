'use client'

import { useTranslations } from 'next-intl'
import type { DispatchRow } from '@/lib/packing/dispatch'
import Ltr from '@/components/ui/Ltr'

/** Parcels riding toward the scan gate; the gate lights up while scanning hands parcels over. CSS only; still for reduced motion. */
export default function Conveyor({ rows, armed = false }: { rows: DispatchRow[]; armed?: boolean }) {
  const t = useTranslations('admin.packing')
  const parcels = rows.filter(r => r.stage === 'packed' || r.stage === 'labelled' || r.stage === 'awaiting_pickup').slice(0, 8)
  return (
    <div className="flex items-center gap-3" aria-label={t('dispatch.conveyor')}>
      <style>{`@keyframes pk-belt{from{transform:translateX(-50%)}to{transform:translateX(0)}}@media (prefers-reduced-motion:reduce){.pk-belt{animation:none!important}}`}</style>
      <div
        className="relative h-14 min-w-0 flex-1 overflow-hidden rounded-lg border border-border-default bg-surface"
        style={{ backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 22px, rgb(127 127 127 / 0.12) 22px 23px)' }}
      >
        {parcels.length === 0 ? (
          <p className="flex h-full items-center justify-center text-xs text-foreground-muted">{t('dispatch.beltEmpty')}</p>
        ) : (
          <div className="pk-belt flex h-full w-max items-center gap-3 px-3" style={{ animation: `pk-belt ${Math.max(18, parcels.length * 6)}s linear infinite` }}>
            {[...parcels, ...parcels].map((p, i) => (
              <div key={`${p.sessionId}-${i}`} aria-hidden={i >= parcels.length} className="flex h-10 w-28 shrink-0 flex-col justify-center rounded-md border border-amber-900/15 bg-[#e2c497] px-1.5 shadow-sm dark:bg-[#8a6a3f]">
                <div className="rounded-sm bg-white px-1 py-0.5">
                  <p className="truncate font-mono text-[9px] font-semibold leading-tight text-zinc-900"><Ltr>{p.orderNumber}</Ltr></p>
                  <div aria-hidden className="mt-0.5 h-1.5 w-full" style={{ background: 'repeating-linear-gradient(90deg,#18181b 0 1px,transparent 1px 3px,#18181b 3px 4px,transparent 4px 6px)' }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg border transition-colors ${armed ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-border-default bg-surface'}`}>
        <span className={`text-[10px] font-semibold tracking-widest ${armed ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground-muted'}`}>{t('dispatch.gate')}</span>
        <span className={`h-1.5 w-1.5 rounded-full ${armed ? 'animate-pulse bg-emerald-500' : 'bg-foreground-muted/40'}`} />
      </div>
    </div>
  )
}
