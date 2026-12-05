'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Inbox, MessagesSquare, Handshake, ShoppingBag } from 'lucide-react'
import { AppDemoShell, useSteps, Done, Tag, Table, rs, type DemoStep } from './kit'

export default function RfqsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'receive', label: t('apps.demos.rfqs.stepReceive'), icon: Inbox },
    { id: 'negotiate', label: t('apps.demos.rfqs.stepNegotiate'), icon: MessagesSquare },
    { id: 'offer', label: t('apps.demos.rfqs.stepOffer'), icon: Handshake },
    { id: 'convert', label: t('apps.words.convert'), icon: ShoppingBag },
  ]
  const thread = [
    { mine: false, text: t('apps.demos.rfqs.ask', { count: 80, price: rs(2600) }) },
    { mine: true, text: t('apps.demos.rfqs.reply', { price: rs(2750) }) },
    { mine: false, text: t('apps.demos.rfqs.counter', { price: rs(2700) }) },
  ]
  const s = useSteps(STEPS)
  const [done, setDone] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.rfqs.caption')}>
      {s.step === 'receive' && <Table cols={['RFQ', t('apps.words.buyer'), t('apps.words.item'), t('apps.words.qty'), t('apps.demos.rfqs.target')]} rows={[['RFQ-012', 'Blue Door Studio', 'Brass lamp', 80, rs(2600)]]} />}
      {s.step === 'negotiate' && <div className="h-full max-w-md space-y-2 text-sm">{thread.map((m, i) => <div key={i} className={`rounded-2xl px-4 py-3 ${m.mine ? 'org-peach ml-10' : 'org-sand mr-10'}`}><p className="text-[11px] text-foreground-muted">{m.mine ? t('apps.words.you') : t('apps.words.buyer')}</p>{m.text}</div>)}</div>}
      {s.step === 'offer' && <Done icon={Handshake} title={t('apps.demos.rfqs.offerTitle', { price: rs(2700), qty: 80 })} copy={t('apps.demos.rfqs.offerCopy')} done={done} onAction={() => setDone(true)} actionLabel={t('apps.demos.rfqs.sendFinal')} doneLabel={t('apps.words.accepted')} action={<Tag tone="ok">{`${rs(216000)} · ${t('apps.words.net30')}`}</Tag>} />}
      {s.step === 'convert' && <Table cols={[t('apps.words.order'), t('apps.words.buyer'), t('apps.words.total'), t('apps.words.status')]} rows={[['#1061', 'Blue Door Studio', rs(216000), <Tag key="t" tone="ok">{t('apps.demos.rfqs.convertedFrom', { id: 'RFQ-012' })}</Tag>]]} />}
    </AppDemoShell>
  )
}
