'use client'

import { useTranslations } from 'next-intl'
import { ShoppingBag, CheckCircle2, Package, Truck, Home } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { Barcode, Bar, Chip, Figure, Film, Laser, Press, Row, Show, Stamp, Status, Thread, Tile, Timeline, Typed, useSample, type Tone } from './motion-a'

/** The order's header: its status chip flips and the thread fills as it moves along. */
function Rail({ at, labels, title }: { at: number; labels: string[]; title: string }) {
  const tone: Tone = at === 0 ? 'bad' : at >= 4 ? 'ok' : 'warn'
  return (
    <div className="mb-3 rounded-2xl bg-surface-elevated p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold text-foreground" title={title}>{title}</span>
        <span className="flex max-w-[55%] shrink-0 justify-end"><Status tone={tone} label={labels[at]} /></span>
      </div>
      <div className="mt-2 flex gap-1">
        {labels.map((label, i) => (
          <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full org-sand">
            <Thread to={i <= at ? 1 : 0} delay={i * 0.08} className="h-full" />
          </span>
        ))}
      </div>
    </div>
  )
}

export default function OrdersDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'lands', label: t('apps.demos.orders.stepLands'), icon: ShoppingBag },
    { id: 'confirm', label: t('apps.demos.orders.stepConfirm'), icon: CheckCircle2 },
    { id: 'pack', label: t('apps.demos.orders.stepPack'), icon: Package },
    { id: 'ship', label: t('apps.demos.orders.stepShip'), icon: Truck },
    { id: 'delivered', label: t('apps.words.delivered'), icon: Home },
  ]
  const labels = [t('apps.words.new'), t('apps.demos.orders.confirmed'), t('apps.demos.orders.packed'), t('apps.words.shipped'), t('apps.words.delivered')]
  const older = [
    { id: '#1042', who: 'Rahul Menon', total: 1198, tone: 'neutral', status: t('apps.words.processing') },
    { id: '#1041', who: 'Priya Sharma', total: 3199, tone: 'ok', status: t('apps.words.shipped') },
  ] as const
  const title = t('apps.demos.orders.confirmTitle', { id: '#1043', name: 'Ananya Iyer' })
  const placed = [
    { label: t('apps.demos.orders.placed'), meta: t('apps.words.todayAt', { time: '10:02' }) },
    { label: t('apps.demos.orders.paidVia', { method: 'UPI' }), meta: rs(2499) },
    { label: t('apps.demos.orders.confirmed'), meta: t('apps.words.todayAt', { time: '10:05' }) },
  ]
  const shipping = [
    { label: t('apps.events.shipmentCreated'), meta: t('apps.words.todayAt', { time: '10:12' }) },
    { label: t('apps.events.pickedUp'), meta: t('apps.words.todayAt', { time: '15:40' }) },
    { label: t('apps.events.inTransit'), meta: `${t('apps.events.hub', { city: 'Chennai' })} · 21:05` },
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4, 3]} caption={t('apps.demos.orders.caption')}>
      {(step, beat) => (
        <>
          {step === 'lands' && (
            <>
              <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
                <Figure label={t('apps.demos.orders.newToday')} value={beat >= 2 ? 7 : 6} accent />
                <Figure label={t('apps.words.pending')} value={beat >= 2 ? 3 : 2} />
                <Figure label={t('apps.demos.orders.revenue')} value={beat >= 2 ? 18240 : 15741} format="inr" className="col-span-2 sm:col-span-1" />
              </div>
              <div className="space-y-2">
                <Show when={beat >= 2} y={-24}>
                  <div className="rounded-[1.125rem] border-2 ecom-accent-border">
                    <Row lead={<Tile kind="headphones" />} title="#1043 · Ananya Iyer" sub={`${item('headphones')} · UPI`} right={<><b className="text-sm tabular-nums text-foreground">{rs(2499)}</b><Chip tone="bad">{t('apps.words.new')}</Chip></>} />
                  </div>
                </Show>
                {older.map(o => (
                  <Row key={o.id} title={`${o.id} · ${o.who}`} right={<><b className="text-sm tabular-nums text-foreground">{rs(o.total)}</b><Chip tone={o.tone}>{o.status}</Chip></>} />
                ))}
              </div>
            </>
          )}

          {step === 'confirm' && (
            <>
              <Rail at={beat >= 3 ? 1 : 0} labels={labels} title={title} />
              <p className="mb-3 text-xs text-foreground-secondary">{t('apps.demos.orders.confirmCopy', { item: `${item('headphones')} × 1`, method: 'UPI', city: 'Chennai 600001' })}</p>
              <Timeline items={placed} done={Math.min(beat, 3)} />
              <div className="mt-4 flex flex-col items-center gap-2 text-center">
                <Press icon={CheckCircle2} label={t('apps.demos.orders.confirmOrder')} done={beat >= 3} doneLabel={t('apps.demos.orders.confirmed')} />
                <Show when={beat >= 4}><Chip tone="ok">{t('apps.demos.orders.notified')}</Chip></Show>
              </div>
            </>
          )}

          {step === 'pack' && (
            <>
              <Rail at={beat >= 4 ? 2 : 1} labels={labels} title={title} />
              <h3 className="mb-2 font-display text-base font-black text-foreground">{t('apps.demos.orders.pickPack')}</h3>
              <Row lead={<Tile kind="headphones" />} title={item('headphones')} sub="NS-HD-01-BLK × 1" right={<Chip>{t('apps.demos.orders.bin')} A-12</Chip>} />
              <div className="relative my-3 grid place-items-center rounded-2xl bg-surface-elevated py-3">
                <Laser on={beat < 3} />
                <Barcode className="h-12" />
              </div>
              <Bar pct={beat >= 3 ? 100 : beat >= 1 ? 40 : 0} />
              <p className="mt-2 text-sm text-foreground-secondary">{beat >= 3 ? t('apps.demos.orders.packedReady') : t('apps.demos.orders.scanSku')}</p>
              <div className="mt-3 text-center"><Press icon={Package} label={t('apps.demos.orders.markPacked')} done={beat >= 4} doneLabel={t('apps.demos.orders.packed')} /></div>
            </>
          )}

          {step === 'ship' && (
            <>
              <Rail at={beat >= 2 ? 3 : 2} labels={labels} title={title} />
              <div className="mb-3 rounded-2xl org-sand p-3">
                <p className="text-[11px] uppercase tracking-widest text-foreground-muted">{t('apps.demos.motionA.courier')} · AWB</p>
                <p className="mt-1 font-display text-2xl font-black tabular-nums text-foreground"><Typed text="1349 2211 0087" run={beat >= 1} ms={50} /></p>
              </div>
              <Timeline items={shipping} done={Math.max(0, beat - 1)} />
            </>
          )}

          {step === 'delivered' && (
            <>
              <Rail at={4} labels={labels} title={title} />
              <div className="flex flex-col items-center pt-2 text-center">
                <Stamp when={beat >= 1}>
                  <span className="grid h-20 w-20 place-items-center rounded-full org-sage"><Home className="h-9 w-9 org-sage-text" /></span>
                </Stamp>
                <h3 className="mt-4 font-display text-2xl font-black text-foreground">{t('apps.demos.orders.deliveredIn', { count: 2 })}</h3>
                <Show when={beat >= 2}><p className="mt-2 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.orders.signedAt', { address: '14 Kasturba Road' })}</p></Show>
                <Show when={beat >= 3} className="mt-3"><Chip tone="ok">{t('apps.demos.orders.reviewSent')}</Chip></Show>
              </div>
            </>
          )}
        </>
      )}
    </Film>
  )
}
