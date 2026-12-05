'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FileSignature, Send, ThumbsUp, ShoppingBag } from 'lucide-react'
import { AppDemoShell, useSteps, Panel, Table, Tag, Done, rs, type DemoStep } from './kit'

export default function QuotationsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'build', label: t('apps.demos.quotations.stepBuild'), icon: FileSignature },
    { id: 'send', label: t('apps.words.send'), icon: Send },
    { id: 'accept', label: t('apps.demos.quotations.stepAccept'), icon: ThumbsUp },
    { id: 'convert', label: t('apps.demos.quotations.stepConvert'), icon: ShoppingBag },
  ]
  const s = useSteps(STEPS)
  const [sent, setSent] = useState(false)
  const [converted, setConverted] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.quotations.caption')}>
      {s.step === 'build' && (
        <Panel title="QT-0017 · Meridian Cafés" action={<Tag tone="neutral">{t('apps.demos.quotations.draft')}</Tag>}>
          <Table cols={[t('apps.words.item'), t('apps.words.qty'), t('apps.demos.quotations.unit'), 'GST', t('apps.words.total')]} rows={[['Clay mug set', 40, rs(760), '12%', rs(34048)], ['Stoneware plate', 60, rs(190), '12%', rs(12768)], [<b key="t">{t('apps.demos.quotations.grandTotal')}</b>, '', '', '', <b key="v">{rs(46816)}</b>]]} />
        </Panel>
      )}
      {s.step === 'send' && (
        <Done icon={Send} title={t('apps.demos.quotations.sendTitle')} copy={t('apps.demos.quotations.sendCopy')} done={sent} onAction={() => setSent(true)} actionLabel={t('apps.demos.quotations.sendQuote')} doneLabel={t('apps.words.sent')} action={<Tag tone="ok">{t('apps.demos.quotations.opened', { count: 2 })}</Tag>} />
      )}
      {s.step === 'accept' && (
        <div className="h-full grid place-items-center text-center">
          <div className="max-w-sm rounded-[2rem] org-sage p-6 sm:p-8">
            <p className="text-xs uppercase tracking-widest org-sage-text">{t('apps.demos.quotations.response')}</p>
            <p className="font-display font-black text-2xl mt-2">{t('apps.words.accepted')}</p>
            <p className="text-sm text-foreground-secondary mt-2">{t('apps.demos.quotations.acceptedDetail', { buyer: 'Meridian Cafés', quote: 'QT-0017', amount: rs(46816) })}</p>
          </div>
        </div>
      )}
      {s.step === 'convert' && (
        <Done icon={ShoppingBag} title={t('apps.demos.quotations.stepConvert')} copy={t('apps.demos.quotations.convertCopy', { id: '#1044' })} done={converted} onAction={() => setConverted(true)} actionLabel={t('apps.words.convert')} doneLabel={t('apps.demos.quotations.orderCreated', { id: '#1044' })} action={<Tag tone="ok">{t('apps.demos.quotations.invoiceReady')}</Tag>} />
      )}
    </AppDemoShell>
  )
}
