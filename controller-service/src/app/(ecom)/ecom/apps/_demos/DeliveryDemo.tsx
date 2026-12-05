'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Truck, PackageSearch, MapPin, Home } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Done, Tag, Table, type DemoStep } from './kit'

export default function DeliveryDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const at = (day: number, time: string) => `${sampleDate(10, day, { weekday: 'short' })} ${time}`
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.delivery.stepCreate'), icon: Truck },
    { id: 'pickup', label: t('apps.demos.delivery.stepPickup'), icon: PackageSearch },
    { id: 'transit', label: t('apps.events.inTransit'), icon: MapPin },
    { id: 'delivered', label: t('apps.words.delivered'), icon: Home },
  ]
  const events = [
    [t('apps.events.shipmentCreated'), 'Chennai · Nova Shop', at(7, '10:12')],
    [t('apps.events.pickedUp'), 'Chennai · Delhivery', at(7, '15:40')],
    [t('apps.events.inTransit'), t('apps.events.hub', { city: 'Bengaluru' }), at(8, '06:20')],
    [t('apps.demos.delivery.outForDelivery'), 'Bengaluru · HSR', at(9, '08:05')],
    [t('apps.words.delivered'), t('apps.demos.delivery.signedBy', { name: 'A. Morgan' }), at(9, '13:47')],
  ]
  const s = useSteps(STEPS)
  const [created, setCreated] = useState(false)
  const shown = { create: 1, pickup: 2, transit: 4, delivered: 5 }[s.step] ?? 1
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.delivery.caption')}>
      {s.step === 'create' ? (
        <Done icon={Truck} title={t('apps.demos.delivery.readyTitle', { id: '#1043' })} copy={t('apps.demos.delivery.createCopy')} done={created} onAction={() => setCreated(true)} actionLabel={t('apps.demos.delivery.stepCreate')} doneLabel="AWB 1349 2211 0087" action={<Tag tone="ok">{t('apps.words.labelReady')}</Tag>} />
      ) : (
        <div className="h-full flex flex-col gap-4">
          <div className="grid grid-cols-5 gap-2">
            {events.map(([e], i) => <div key={e} className={`h-2 rounded-full ${i < shown ? 'ecom-accent-bg' : 'org-sand'}`} />)}
          </div>
          <Table cols={[t('apps.words.event'), t('apps.demos.delivery.where'), t('apps.words.when')]} rows={events.slice(0, shown).reverse()} />
          {s.step === 'delivered' && <Tag tone="ok">{t('apps.demos.delivery.notified', { count: 3 })}</Tag>}
        </div>
      )}
    </AppDemoShell>
  )
}
