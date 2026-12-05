'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link2, ImagePlus, CalendarClock, Heart } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Done, Tag, Stat, Field, rs, type DemoStep } from './kit'
import ProductArt from '@controller/app/(ecom)/ecom/_demo/ProductArt'

export default function SocialDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'connect', label: t('apps.demos.social.stepConnect'), icon: Link2 },
    { id: 'post', label: t('apps.demos.social.stepPost'), icon: ImagePlus },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'engage', label: t('apps.demos.social.stepEngage'), icon: Heart },
  ]
  const s = useSteps(STEPS)
  const [c, setC] = useState(false)
  const [sch, setSch] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.social.caption')}>
      {s.step === 'connect' && <Done icon={Link2} title={t('apps.demos.social.connectTitle')} copy={t('apps.demos.social.connectCopy')} done={c} onAction={() => setC(true)} actionLabel={t('apps.demos.social.connect')} doneLabel={t('apps.demos.social.connected')} action={<Tag tone="ok">{t('apps.demos.social.pageTag', { handle: '@novashop', name: 'Nova Shop' })}</Tag>} />}
      {s.step === 'post' && <div className="h-full grid grid-cols-1 sm:grid-cols-2 gap-4"><div className="rounded-2xl org-peach grid place-items-center py-6 sm:py-0"><ProductArt category="Electronics" className="w-32 h-32" /></div><div className="space-y-3"><Field label={t('apps.demos.social.postCaption')} value={t('apps.demos.social.postText', { product: 'Wireless Headphones', price: rs(2499) })} /><Field label={t('apps.demos.social.link')} value="/products/wireless-headphones" /><Field label={t('apps.demos.social.hashtags')} value="#novashop #audio" /></div></div>}
      {s.step === 'schedule' && <Done icon={CalendarClock} title={t('apps.demos.social.postBoth')} copy={t('apps.demos.social.bestTime')} done={sch} onAction={() => setSch(true)} actionLabel={t('apps.demos.social.scheduleAt', { when: `${sampleDate(10, 12, { weekday: 'short' })} 19:00` })} doneLabel={t('apps.words.scheduled')} action={<Tag tone="ok">Instagram + Facebook</Tag>} />}
      {s.step === 'engage' && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><Stat label={t('apps.demos.social.reach')} value="8.4k" /><Stat label={t('apps.demos.social.likes')} value="612" tone="accent" /><Stat label={t('apps.demos.social.clicks')} value="233" /><Stat label={t('apps.words.orders')} value={14} /></div>}
    </AppDemoShell>
  )
}
