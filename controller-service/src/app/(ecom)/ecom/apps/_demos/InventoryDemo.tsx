'use client'

import { useTranslations } from 'next-intl'
import { Boxes, AlertTriangle, SlidersHorizontal, Barcode as BarcodeIcon, ClipboardList, Send } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Alarm, Bar, Barcode, Chip, Figure, Film, Head, Laser, Press, Row, Show, Tile, useSample } from './motion-a'

const ROWS = [
  { item: 'headphones', sku: 'NS-HD-01', qty: 42, min: 10 },
  { item: 'mugSet', sku: 'NS-MG-04', qty: 3, min: 8 },
  { item: 'lamp', sku: 'NS-LP-02', qty: 17, min: 5 },
  { item: 'throw', sku: 'NS-TH-09', qty: 0, min: 6 },
] as const
const SERIALS = ['SN-77012', 'SN-77013', 'SN-77014', 'SN-77015']

export default function InventoryDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'stock', label: t('apps.demos.inventory.stepStock'), icon: Boxes },
    { id: 'alert', label: t('apps.demos.inventory.stepAlert'), icon: AlertTriangle },
    { id: 'adjust', label: t('apps.demos.inventory.stepAdjust'), icon: SlidersHorizontal },
    { id: 'serials', label: t('apps.demos.inventory.stepSerials'), icon: BarcodeIcon },
    { id: 'reorder', label: t('apps.demos.inventory.stepReorder'), icon: ClipboardList },
  ]
  const mug = item('mugSet')
  const history = [
    { when: t('apps.words.justNow'), change: '+2', why: t('apps.demos.inventory.manualCount') },
    { when: t('apps.words.daysAgo', { count: 2 }), change: '−5', why: t('apps.words.orderRef', { id: '#1042' }) },
    { when: t('apps.words.daysAgo', { count: 6 }), change: '+12', why: 'GRN-0021' },
  ]
  return (
    <Film steps={STEPS} beats={[6, 4, 5, 5, 4]} caption={t('apps.demos.inventory.caption')}>
      {(step, beat) => (
        <>
          {step === 'stock' && (
            <>
              <Head title={t('apps.demos.inventory.onHandTitle')} />
              <div className="space-y-2">
                {ROWS.map((r, i) => {
                  const shown = beat > i
                  const low = r.qty <= r.min
                  return (
                    <Alarm key={r.sku} on={shown && low} className="bg-surface-elevated px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{item(r.item)}</span>
                        <Show when={shown} x={8} y={0} className="flex max-w-[55%] shrink-0 justify-end">
                          <Chip tone={r.qty === 0 ? 'bad' : low ? 'blush' : 'ok'}>
                            {r.qty === 0 ? t('apps.demos.inventory.outOfStock') : low ? t('apps.demos.inventory.low') : t('apps.words.inStock')}
                          </Chip>
                        </Show>
                      </div>
                      <div className="mt-1.5 flex items-center gap-3">
                        <Bar pct={shown ? (r.qty / 50) * 100 : 0} color={low ? 'var(--org-accent)' : 'var(--org-mint-deep)'} className="flex-1" />
                        <span className="shrink-0 text-xs tabular-nums text-foreground-muted">
                          <CountUp value={shown ? r.qty : 0} className="font-semibold text-foreground" /> · {t('apps.demos.inventory.min')} {r.min}
                        </span>
                      </div>
                    </Alarm>
                  )
                })}
              </div>
            </>
          )}

          {step === 'alert' && (
            <>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <Figure label={t('apps.words.lowStock')} value={beat >= 1 ? 1 : 0} accent />
                <Figure label={t('apps.demos.inventory.outOfStock')} value={beat >= 1 ? 1 : 0} />
                <Figure label={t('apps.demos.inventory.skusTracked')} value={beat >= 1 ? ROWS.length : 0} />
              </div>
              <Show when={beat >= 2} x={36} y={0} className="mt-3">
                <Alarm on={beat >= 2} className="org-blush p-4">
                  <div className="flex items-start gap-3">
                    <Tile kind="mugSet" />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-display text-base font-black leading-tight text-foreground">
                        <span className="ecom-live-dot shrink-0" />
                        <span className="min-w-0 break-words">{t('apps.demos.inventory.runningLow', { product: mug })}</span>
                      </p>
                      <p className="mt-1 text-sm text-foreground-secondary">{t('apps.demos.inventory.lowDetail', { left: 3, min: 8 })}</p>
                    </div>
                  </div>
                </Alarm>
              </Show>
              <div className="mt-3 flex flex-wrap gap-2">
                <Show when={beat >= 3}><Chip tone="ok">✓ WhatsApp</Chip></Show>
                <Show when={beat >= 4}><Chip tone="ok">✓ {t('apps.words.email')}</Chip></Show>
              </div>
            </>
          )}

          {step === 'adjust' && (
            <>
              <Head title={t('apps.demos.inventory.adjustTitle', { product: mug })} />
              <div className="mb-3 flex items-center justify-center gap-5 rounded-3xl org-mist py-3">
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-elevated text-lg font-bold">−</span>
                <CountUp value={3 + Math.min(beat, 2)} duration={0.4} className="w-14 text-center font-display text-4xl font-black text-foreground" />
                <Press label="+" round tick={Math.min(beat, 2)} />
              </div>
              <div className="space-y-2">
                {history.map((h, i) => (
                  <Show key={h.why} when={beat >= 3 + i}>
                    <Row title={h.why} sub={h.when} right={<Chip tone={h.change.startsWith('+') ? 'ok' : 'blush'}>{h.change}</Chip>} />
                  </Show>
                ))}
              </div>
            </>
          )}

          {step === 'serials' && (
            <>
              <Head title={t('apps.demos.inventory.batchTitle', { product: item('headphones'), batch: 'B-2406' })} />
              <div className="relative space-y-2">
                <Laser on={beat < SERIALS.length} />
                {SERIALS.map((sn, i) => (
                  <Row
                    key={sn}
                    lead={<Barcode unit={1} className="h-8 w-14 shrink-0" />}
                    title={sn}
                    sub={`${t('apps.demos.inventory.batch')} B-2406 · ${t('apps.demos.inventory.expiry')} —`}
                    right={
                      <Show when={beat > i} x={8} y={0}>
                        <Chip tone={i === 1 ? 'warn' : 'ok'}>{i === 1 ? t('apps.demos.inventory.sold') : t('apps.demos.inventory.available')}</Chip>
                      </Show>
                    }
                  />
                ))}
              </div>
            </>
          )}

          {step === 'reorder' && (
            <div className="flex h-full flex-col items-center justify-center">
              <Show when={beat >= 1} className="w-full max-w-sm rounded-3xl org-mist p-4">
                <div className="flex items-start gap-3">
                  <Tile kind="mugSet" />
                  <div className="min-w-0">
                    <p className="font-display text-lg font-black leading-tight text-foreground">{t('apps.demos.inventory.reorderTitle')}</p>
                    <p className="mt-1 text-sm text-foreground-secondary">{t('apps.demos.inventory.reorderCopy', { qty: 24, product: mug, supplier: 'Kiln & Co.' })}</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-surface-elevated px-3 py-2 text-sm">
                  <span className="min-w-0 truncate text-foreground-secondary">PO-0031 · 24 × {mug}</span>
                  <b className="shrink-0 tabular-nums text-foreground">{rs(7440)}</b>
                </div>
              </Show>
              <div className="mt-4 max-w-full"><Press icon={ClipboardList} label={t('apps.demos.inventory.raisePo')} done={beat >= 2} doneLabel={t('apps.demos.inventory.poRaised', { id: 'PO-0031' })} /></div>
              <Show when={beat >= 3} x={-40} y={0} className="mt-3">
                <Chip tone="ok" icon={Send}>{t('apps.demos.inventory.sentToSupplier')}</Chip>
              </Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
