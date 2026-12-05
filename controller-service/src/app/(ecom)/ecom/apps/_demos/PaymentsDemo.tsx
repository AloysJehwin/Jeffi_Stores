'use client'

import { useTranslations } from 'next-intl'
import { CreditCard, CheckCircle2, Split, Landmark } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Table, Tag, Stat, Btn, rs, type DemoStep } from './kit'

export default function PaymentsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const month = sampleDate(10, 7, { month: 'short' })
  const STEPS: DemoStep[] = [
    { id: 'checkout', label: t('apps.demos.payments.stepCheckout'), icon: CreditCard },
    { id: 'captured', label: t('apps.demos.payments.captured'), icon: CheckCircle2 },
    { id: 'split', label: t('apps.demos.payments.stepSplit'), icon: Split },
    { id: 'settled', label: t('apps.demos.payments.stepSettled'), icon: Landmark },
  ]
  const s = useSteps(STEPS)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'checkout' ? 'novastore.jeffistores.in' : t('apps.demos.payments.caption')}>
      {s.step === 'checkout' && (
        <div className="h-full grid place-items-center">
          <div className="w-full max-w-sm rounded-[2rem] org-sand p-5 sm:p-6 space-y-4">
            <p className="font-display font-black text-xl">{t('apps.demos.payments.pay', { amount: rs(2499) })}</p>
            <div className="grid grid-cols-2 gap-2">{['UPI', t('apps.words.card'), t('apps.demos.payments.netbanking'), t('apps.demos.payments.cashOnDelivery')].map((m, i) => <span key={m} className={`rounded-full px-3 py-2 text-sm text-center ${i === 0 ? 'ecom-accent-bg text-white' : 'bg-surface-elevated'}`}>{m}</span>)}</div>
            <Btn>{t('apps.demos.payments.payWithUpi')}</Btn>
          </div>
        </div>
      )}
      {s.step === 'captured' && <Table cols={[t('apps.demos.payments.payment'), t('apps.words.order'), t('apps.words.method'), t('apps.words.amount'), t('apps.words.status')]} rows={[['pay_Nx82…', '#1043', 'UPI', rs(2499), <Tag key="t" tone="ok">{t('apps.demos.payments.captured')}</Tag>], ['cod', '#1042', 'COD', rs(1198), <Tag key="t" tone="warn">{t('apps.demos.payments.onDelivery')}</Tag>]]} />}
      {s.step === 'split' && (
        <div className="h-full flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1"><Stat label={t('apps.demos.payments.gross')} value={rs(2499)} /><Stat label={t('apps.demos.payments.gatewayFee')} value={rs(49)} /><Stat label={t('apps.demos.payments.yourShare')} value={rs(2450)} tone="accent" /></div>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.payments.splitNote')}</p>
        </div>
      )}
      {s.step === 'settled' && <Table cols={[t('apps.demos.payments.settlement'), t('apps.demos.payments.period'), t('apps.words.amount'), t('apps.demos.payments.to'), t('apps.words.status')]} rows={[['setl_01', t('apps.words.dayRange', { from: '7', to: '9', month }), rs(18240), 'HDFC ••4421', <Tag key="t" tone="ok">{t('apps.words.paid')}</Tag>], ['setl_02', t('apps.words.dayRange', { from: '10', to: '12', month }), rs(9310), 'HDFC ••4421', <Tag key="t" tone="warn">T+2</Tag>]]} />}
    </AppDemoShell>
  )
}
