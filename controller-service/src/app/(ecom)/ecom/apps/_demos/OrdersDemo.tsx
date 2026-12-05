'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ShoppingBag, CheckCircle2, Package, Truck, Home } from 'lucide-react'
import { AppDemoShell, useSteps, Panel, Btn, Table, Tag, Stat, Done, Progress, rs, type DemoStep } from './kit'

export default function OrdersDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'lands', label: t('apps.demos.orders.stepLands'), icon: ShoppingBag },
    { id: 'confirm', label: t('apps.demos.orders.stepConfirm'), icon: CheckCircle2 },
    { id: 'pack', label: t('apps.demos.orders.stepPack'), icon: Package },
    { id: 'ship', label: t('apps.demos.orders.stepShip'), icon: Truck },
    { id: 'delivered', label: t('apps.words.delivered'), icon: Home },
  ]
  const s = useSteps(STEPS)
  const [confirmed, setConfirmed] = useState(false)
  const [packed, setPacked] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.orders.caption')}>
      {s.step === 'lands' && (
        <div className="h-full flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1"><Stat label={t('apps.demos.orders.newToday')} value={7} tone="accent" /><Stat label={t('apps.words.pending')} value={3} /><Stat label={t('apps.demos.orders.revenue')} value={rs(18240)} /></div>
          <Table cols={[t('apps.words.order'), t('apps.words.customer'), t('apps.words.total'), t('apps.words.method'), t('apps.words.status')]} rows={[['#1043', 'Alex Morgan', rs(2499), 'UPI', <Tag key="t" tone="warn">{t('apps.words.new')}</Tag>], ['#1042', 'Priya S.', rs(1198), 'COD', <Tag key="t" tone="neutral">{t('apps.words.processing')}</Tag>], ['#1041', 'Rahul K.', rs(3199), t('apps.words.card'), <Tag key="t" tone="ok">{t('apps.words.shipped')}</Tag>]]} />
        </div>
      )}
      {s.step === 'confirm' && (
        <Done icon={CheckCircle2} title={t('apps.demos.orders.confirmTitle', { id: '#1043', name: 'Alex Morgan' })} copy={t('apps.demos.orders.confirmCopy', { item: 'Wireless Headphones × 1', method: 'UPI', city: 'Chennai 600001' })} done={confirmed} onAction={() => setConfirmed(true)} actionLabel={t('apps.demos.orders.confirmOrder')} doneLabel={t('apps.demos.orders.confirmed')} action={<Tag tone="ok">{t('apps.demos.orders.notified')}</Tag>} />
      )}
      {s.step === 'pack' && (
        <Panel title={t('apps.demos.orders.pickPack')} action={<Btn onClick={() => setPacked(true)} disabled={packed}>{packed ? t('apps.demos.orders.packed') : t('apps.demos.orders.markPacked')}</Btn>}>
          <div className="space-y-4 max-w-lg">
            <Table cols={[t('apps.words.item'), 'SKU', t('apps.words.qty'), t('apps.demos.orders.bin')]} rows={[['Wireless Headphones · Black', 'NS-HD-01-BLK', 1, 'A-12']]} />
            <Progress value={packed ? 100 : 40} />
            <p className="text-sm text-foreground-secondary">{packed ? t('apps.demos.orders.packedReady') : t('apps.demos.orders.scanSku')}</p>
          </div>
        </Panel>
      )}
      {s.step === 'ship' && (
        <div className="h-full flex flex-col gap-4 max-w-lg">
          <div className="rounded-2xl org-sand p-5"><p className="text-xs uppercase tracking-widest text-foreground-muted">Delhivery AWB</p><p className="font-display font-black text-2xl mt-1">1349 2211 0087</p></div>
          <Table cols={[t('apps.words.event'), t('apps.words.when')]} rows={[[t('apps.events.shipmentCreated'), t('apps.words.todayAt', { time: '10:12' })], [t('apps.events.pickedUp'), t('apps.words.todayAt', { time: '15:40' })], [`${t('apps.events.inTransit')} · ${t('apps.events.hub', { city: 'Chennai' })}`, t('apps.words.todayAt', { time: '21:05' })]]} />
        </div>
      )}
      {s.step === 'delivered' && (
        <Done icon={Home} title={t('apps.words.delivered')} copy={t('apps.demos.orders.signedAt', { address: '14 Marina Ave' })} done onAction={() => {}} actionLabel="" doneLabel={t('apps.demos.orders.deliveredIn', { count: 2 })} action={<Tag tone="ok">{t('apps.demos.orders.reviewSent')}</Tag>} />
      )}
    </AppDemoShell>
  )
}
