'use client'

import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { Truck, PackageSearch, MapPin, Home } from 'lucide-react'
import { useSampleDate, type DemoStep } from './kit'
import { Chip, Film, Press, Show, Timeline } from './motion-a'

const STOPS = [[22, 92], [82, 44], [150, 80], [218, 36], [278, 70]] as const

/** The parcel rides the route from stop `from` to stop `at`, and the road behind it fills in. */
function Route({ from, at }: { from: number; at: number }) {
  const reduce = useReducedMotion()
  const to = (stop: number) => ({ x: STOPS[stop][0], y: STOPS[stop][1] })
  return (
    <svg viewBox="0 0 300 112" aria-hidden className="mx-auto mb-3 w-full max-w-md rounded-3xl org-sand">
      {STOPS.slice(1).map(([x, y], i) => (
        <g key={i} strokeWidth="3.5" strokeLinecap="round">
          <line x1={STOPS[i][0]} y1={STOPS[i][1]} x2={x} y2={y} stroke="var(--org-sand-deep)" strokeDasharray="2 8" />
          <motion.line
            x1={STOPS[i][0]}
            y1={STOPS[i][1]}
            x2={x}
            y2={y}
            stroke="var(--org-burgundy)"
            initial={reduce ? false : { pathLength: i < from ? 1 : 0, opacity: i < from ? 1 : 0 }}
            animate={{ pathLength: i < at ? 1 : 0, opacity: i < at ? 1 : 0 }}
            transition={{ duration: reduce ? 0 : 0.55, ease: 'linear' }}
          />
        </g>
      ))}
      {STOPS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="5" strokeWidth="2.5" stroke="var(--org-burgundy)" fill={i <= at ? 'var(--org-burgundy)' : 'var(--color-surface-elevated)'} />
      ))}
      <motion.g initial={reduce ? false : to(from)} animate={to(at)} transition={{ duration: reduce ? 0 : 0.55, ease: 'linear' }}>
        <rect x="-12" y="-27" width="24" height="20" rx="4" fill="var(--org-gold)" />
        <path d="M0 -27v20M-12 -19h24" stroke="var(--org-burgundy)" strokeWidth="2.5" />
      </motion.g>
      <g fontSize="10" fontWeight="600" fill="var(--color-foreground-muted)" textAnchor="middle">
        <text x="30" y="108">Chennai</text>
        <text x="256" y="95">Bengaluru</text>
      </g>
    </svg>
  )
}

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
    { label: t('apps.events.shipmentCreated'), meta: `Chennai · Nova Shop · ${at(7, '10:12')}` },
    { label: t('apps.events.pickedUp'), meta: `Chennai · ${t('apps.demos.motionA.courier')} · ${at(7, '15:40')}` },
    { label: t('apps.events.inTransit'), meta: `${t('apps.events.hub', { city: 'Bengaluru' })} · ${at(8, '06:20')}` },
    { label: t('apps.demos.delivery.outForDelivery'), meta: `Bengaluru · HSR · ${at(9, '08:05')}` },
    { label: t('apps.words.delivered'), meta: `${t('apps.demos.delivery.signedBy', { name: 'A. Iyer' })} · ${at(9, '13:47')}` },
  ]
  // The last four events up to `n`, so the list never outgrows the frame.
  const upTo = (n: number) => events.slice(Math.max(0, n - 4), n)
  return (
    <Film steps={STEPS} beats={[4, 3, 4, 4]} caption={t('apps.demos.delivery.caption')}>
      {(step, beat) => (
        <>
          {step === 'create' && (
            <>
              <Route from={0} at={0} />
              <div className="text-center">
                <h3 className="font-display text-xl font-black text-foreground">{t('apps.demos.delivery.readyTitle', { id: '#1043' })}</h3>
                <p className="mx-auto mt-2 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.delivery.createCopy')}</p>
                <div className="mt-3 flex justify-center gap-1.5">
                  {['Delhivery', 'Shiprocket'].map((c, i) => (
                    <span key={c} className={`rounded-full px-3 py-1 text-xs font-medium ${i === 0 ? 'org-burgundy-bg' : 'bg-surface-elevated text-foreground-secondary'}`}>{c}</span>
                  ))}
                </div>
                <div className="mt-3"><Press icon={Truck} label={t('apps.demos.delivery.stepCreate')} done={beat >= 2} doneLabel="AWB 1349 2211 0087" /></div>
                <Show when={beat >= 3} className="mt-3"><Chip tone="ok">{t('apps.words.labelReady')}</Chip></Show>
              </div>
            </>
          )}

          {step === 'pickup' && (
            <>
              <Route from={0} at={beat >= 1 ? 1 : 0} />
              <Timeline items={upTo(2)} done={Math.min(beat, 2)} />
            </>
          )}

          {step === 'transit' && (
            <>
              <Route from={1} at={beat >= 3 ? 3 : beat >= 1 ? 2 : 1} />
              <Timeline items={upTo(4)} done={beat >= 3 ? 4 : beat >= 1 ? 3 : 2} />
            </>
          )}

          {step === 'delivered' && (
            <>
              <Route from={3} at={beat >= 1 ? 4 : 3} />
              <Timeline items={upTo(5)} done={beat >= 1 ? 4 : 3} />
              <Show when={beat >= 2} className="mt-2 text-center"><Chip tone="ok">{t('apps.demos.delivery.notified', { count: 3 })}</Chip></Show>
            </>
          )}
        </>
      )}
    </Film>
  )
}
