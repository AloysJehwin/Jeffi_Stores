'use client'

import { useTranslations } from 'next-intl'
import { ListChecks, ScanLine, Package, Printer, Truck, Camera } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { type DemoStep } from './kit'
import { Alarm, Barcode, Bar, Chip, Film, Head, Laser, Press, Row, Show, Status, Tick, Tile, useSample } from './motion-a'

const BOXES = ['box', 'poly', 'tube', 'case'] as const

// i18n-keys: controller.ecom.apps.demos.packingStation.kind.*
export default function PackingStationDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'queue', label: t('apps.demos.packingStation.stepQueue'), icon: ListChecks },
    { id: 'pack', label: t('apps.demos.packingStation.stepPack'), icon: ScanLine },
    { id: 'box', label: t('apps.demos.packingStation.stepBox'), icon: Package },
    { id: 'labels', label: t('apps.demos.packingStation.stepLabels'), icon: Printer },
    { id: 'dispatch', label: t('apps.demos.packingStation.stepDispatch'), icon: Truck },
  ]
  const lines = [{ k: 'headphones', qty: 1 }, { k: 'lamp', qty: 2 }, { k: 'mugSet', qty: 1 }] as const
  const queue = [
    { id: '#1043', who: 'Ananya Iyer', n: 3 },
    { id: '#1044', who: 'Rahul Menon', n: 1 },
    { id: '#1045', who: 'Priya Sharma', n: 2 },
  ]
  return (
    <Film steps={STEPS} beats={[4, 5, 5, 4, 4]} caption={t('apps.demos.packingStation.caption')}>
      {(step, beat) => (
        <>
          {step === 'queue' && (
            <>
              <Head title={t('apps.demos.packingStation.queueTitle')} right={<Chip>{t('apps.demos.packingStation.warehouse', { name: 'Nova Chennai' })}</Chip>} />
              <div className="space-y-2">
                {queue.map((o, i) => (
                  <Show key={o.id} when={beat > i} x={-16} y={0}>
                    <Row lead={<Tile kind="parcel" />} title={`${o.id} · ${o.who}`} sub={t('apps.demos.packingStation.items', { count: o.n })} right={i === 0 && beat >= 4 ? <Chip tone="ok">{t('apps.demos.packingStation.opened')}</Chip> : i === 2 ? <Chip tone="warn">{t('apps.demos.packingStation.draft')}</Chip> : undefined} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.packingStation.draftLink')}</p></Show>
            </>
          )}

          {step === 'pack' && (
            <>
              <Head title={`#1043 · Ananya Iyer`} right={<Chip tone={beat >= 4 ? 'ok' : 'neutral'}>{t('apps.demos.packingStation.packedOf', { packed: lines.reduce((n, l, i) => n + (beat >= i + 2 ? l.qty : 0), 0), total: 4 })}</Chip>} />
              <div className="relative space-y-2">
                <Laser on={beat < 2} />
                {lines.map((l, i) => {
                  const done = beat >= i + 2
                  return (
                    <Row key={l.k} lead={<Tick on={done} />} title={item(l.k)} sub={t('apps.demos.packingStation.qtyLine', { count: l.qty })} right={<Chip tone={done ? 'ok' : 'neutral'}>{done ? t('apps.demos.packingStation.packed') : t('apps.demos.packingStation.scanOrTick')}</Chip>} />
                  )
                })}
              </div>
              <Show when={beat >= 5} className="mt-3"><Chip tone="rose">{t('apps.demos.packingStation.holdOption')}</Chip></Show>
            </>
          )}

          {step === 'box' && (
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-2">
                {BOXES.map((b, i) => (
                  <Show key={b} when={beat >= 1} y={8} delay={i * 0.08}>
                    <div className={`rounded-xl px-2 py-3 text-center text-xs font-semibold ${i === 0 && beat >= 2 ? 'org-burgundy-bg' : 'bg-surface-elevated text-foreground'}`}>{t(`apps.demos.packingStation.kind.${b}`)}</div>
                  </Show>
                ))}
              </div>
              <Show when={beat >= 2}><Chip tone="ok">{t('apps.demos.packingStation.suggested', { kind: t('apps.demos.packingStation.kind.box'), size: '30 × 22 × 12 cm' })}</Chip></Show>
              <Show when={beat >= 3}><Row title={t('apps.demos.packingStation.weight')} sub={t('apps.demos.packingStation.expected', { weight: '1.8 kg' })} right={<b className="tabular-nums"><CountUp value={beat >= 3 ? 1.9 : 0} decimals={1} /> kg</b>} /></Show>
              <Show when={beat >= 4}><Row lead={<Camera className="h-5 w-5 shrink-0 ecom-accent-text" aria-hidden />} title={t('apps.demos.packingStation.proof')} right={<Chip tone="ok">{t('apps.demos.packingStation.photos', { count: 2 })}</Chip>} /></Show>
              <Show when={beat >= 5}><Press done label={t('apps.demos.packingStation.seal')} doneLabel={t('apps.demos.packingStation.sealed', { id: '#1043' })} /></Show>
            </div>
          )}

          {step === 'labels' && (
            <>
              <Head title={t('apps.demos.packingStation.labelsTitle')} right={<Chip>{t('apps.demos.packingStation.perLine')}</Chip>} />
              <div className="grid grid-cols-3 gap-2">
                {lines.map((l, i) => (
                  <Show key={l.k} when={beat > i} y={8}>
                    <div className="rounded-xl bg-surface-elevated p-2 text-center"><p className="truncate text-[11px] font-semibold">{item(l.k)}</p><Barcode unit={1} className="mt-1 h-8" /><p className="mt-1 text-[11px] text-foreground-muted">× {l.qty}</p></div>
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><Press icon={Printer} label={t('apps.words.print')} done doneLabel={t('apps.demos.packingStation.labelCount', { count: 3 })} /></Show>
            </>
          )}

          {step === 'dispatch' && (
            <>
              <Head title={t('apps.demos.packingStation.dispatchTitle')} right={<Chip>{t('apps.demos.packingStation.waiting', { count: beat >= 3 ? 2 : 3 })}</Chip>} />
              <div className="space-y-2">
                <Row title="#1043" sub={t('apps.demos.packingStation.awb', { awb: '1349 2211 0087' })} right={<Status tone={beat >= 2 ? (beat >= 3 ? 'ok' : 'warn') : 'neutral'} label={beat >= 3 ? t('apps.demos.packingStation.handedOver') : beat >= 2 ? t('apps.demos.packingStation.awaitingPickup') : t('apps.demos.packingStation.sealedStage')} />} />
                <Alarm on={beat >= 1 && beat < 3} className="bg-surface-elevated"><Row title="#1042" sub={t('apps.demos.packingStation.boxes', { count: 2 })} right={<Chip tone="rose">{t('apps.demos.packingStation.notBooked')}</Chip>} /></Alarm>
              </div>
              <Bar pct={beat >= 3 ? 100 : 33} className="mt-3" />
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.packingStation.scanHandOver')}</p></Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
