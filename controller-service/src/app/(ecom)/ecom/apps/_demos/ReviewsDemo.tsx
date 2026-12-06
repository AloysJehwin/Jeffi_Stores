'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { MailCheck, Star, ShieldCheck, Store } from 'lucide-react'
import { AppDemoShell, useSteps, Panel, Btn, Table, Tag, Done, type DemoStep } from './kit'

const Stars = ({ n }: { n: number }) => <span className="ecom-accent-text tracking-tight">{'★'.repeat(n)}<span className="opacity-30">{'★'.repeat(5 - n)}</span></span>

export default function ReviewsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'request', label: t('apps.demos.reviews.stepRequest'), icon: MailCheck },
    { id: 'rate', label: t('apps.demos.reviews.stepRate'), icon: Star },
    { id: 'moderate', label: t('apps.demos.reviews.stepModerate'), icon: ShieldCheck },
    { id: 'pdp', label: t('apps.demos.reviews.stepPdp'), icon: Store },
  ]
  const s = useSteps(STEPS)
  const [sent, setSent] = useState(false)
  const [approved, setApproved] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'pdp' ? 'novastore.jeffistores.in' : t('apps.demos.reviews.caption')}>
      {s.step === 'request' && (
        <Done icon={MailCheck} title={t('apps.demos.reviews.deliveredTitle', { id: '#1043', count: 3 })} copy={t('apps.demos.reviews.requestCopy')} done={sent} onAction={() => setSent(true)} actionLabel={t('apps.demos.reviews.sendRequest')} doneLabel={t('apps.demos.reviews.requestSent')} action={<Tag tone="ok">{t('apps.demos.reviews.opened')}</Tag>} />
      )}
      {s.step === 'rate' && (
        <div className="h-full grid place-items-center">
          <div className="max-w-sm w-full rounded-[2rem] org-sand p-6">
            <p className="text-xs text-foreground-muted">Alex Morgan · Wireless Headphones</p>
            <p className="text-2xl mt-2"><Stars n={5} /></p>
            <p className="text-sm text-foreground mt-3">{t('apps.demos.reviews.quote')}</p>
          </div>
        </div>
      )}
      {s.step === 'moderate' && (
        <Panel title={t('apps.demos.reviews.pendingReviews')} action={<Btn onClick={() => setApproved(true)} disabled={approved}>{approved ? t('apps.words.approved') : t('apps.words.approve')}</Btn>}>
          <Table cols={[t('apps.words.customer'), t('apps.words.product'), t('apps.demos.reviews.rating'), t('apps.words.status')]} rows={[['Alex Morgan', 'Wireless Headphones', <Stars key="s" n={5} />, <Tag key="t" tone={approved ? 'ok' : 'warn'}>{approved ? t('apps.words.published') : t('apps.words.pending')}</Tag>], ['Priya S.', 'Clay mug set', <Stars key="s" n={4} />, <Tag key="t" tone="ok">{t('apps.words.published')}</Tag>]]} />
        </Panel>
      )}
      {s.step === 'pdp' && (
        <div className="h-full max-w-md space-y-3">
          <p className="font-display font-black text-2xl">Wireless Headphones</p>
          <p className="text-sm"><Stars n={5} /> <span className="text-foreground-muted">{t('apps.demos.reviews.summary', { rating: '4.8', count: 23 })}</span></p>
          <div className="rounded-2xl bg-surface-elevated p-4 text-sm"><p className="font-semibold">Alex Morgan <Tag tone="ok">{t('apps.words.verified')}</Tag></p><p className="mt-1 text-foreground-secondary">{t('apps.demos.reviews.quoteShort')}</p></div>
        </div>
      )}
    </AppDemoShell>
  )
}
