import { View } from 'react-native'
import { useTranslations } from 'use-intl'
import { Label, Radio, cn } from '../../ui'
import type { PayMethod } from './checkoutStore'
import { manualChoice, type ManualMethod } from '../../api/manualPay'

// Mirror of the web's components/payments/PaymentSections: a "UPI" section (the app's own UPI flow) above
// "Other payment methods" (Razorpay without UPI, bank transfer, the store's manual methods, COD, the business portal's
// manual payment). Without UPI
// it's the flat "Payment Method" list. The host keeps its pay button.

export function PaymentSections({
  value,
  onChange,
  upi,
  razorpay,
  bank,
  cod,
  manual,
  methods,
  compact,
  className,
}: {
  value: PayMethod
  onChange: (method: PayMethod) => void
  upi: boolean
  razorpay: boolean
  bank?: boolean
  cod?: boolean
  manual?: boolean
  /** The store's manual methods (PayPal, Wise…), one row each. */
  methods?: ManualMethod[]
  /** Plain rows instead of bordered cards (inside a notice). */
  compact?: boolean
  className?: string
}) {
  const tr = useTranslations('mobile.payment')
  const card = !compact
  const others = (
    <>
      {razorpay && (
        <Radio
          card={card}
          selected={value === 'razorpay'}
          onSelect={() => onChange('razorpay')}
          label={tr('methods.online')}
          description={upi ? tr('methods.onlineWithUpi') : tr('methods.onlineNoUpi')}
        />
      )}
      {bank && <Radio card={card} selected={value === 'bank_transfer'} onSelect={() => onChange('bank_transfer')} label={tr('methods.bank')} description={tr('methods.bankHint')} />}
      {methods?.map(m => (
        <Radio
          key={m.id}
          card={card}
          selected={value === manualChoice(m.id)}
          onSelect={() => onChange(manualChoice(m.id))}
          label={m.name}
          description={tr('methods.manualMethodHint')}
        />
      ))}
      {cod && <Radio card={card} selected={value === 'cod'} onSelect={() => onChange('cod')} label={tr('methods.cod')} description={tr('methods.codHint')} />}
      {manual && (
        <Radio
          card={card}
          selected={value === 'manual'}
          onSelect={() => onChange('manual')}
          label={tr('methods.manual')}
          description={tr('methods.manualHint')}
        />
      )}
    </>
  )
  if (!upi) {
    return (
      <View className={cn('gap-2', className)}>
        <Label>{tr('methods.heading')}</Label>
        {others}
      </View>
    )
  }
  return (
    <View className={cn('gap-4', className)}>
      <View className="gap-2">
        {/* i18n-ignore: UPI is a name */}
        <Label>UPI</Label>
        <Radio card={card} selected={value === 'upi'} onSelect={() => onChange('upi')} label={tr('methods.upi')} description={tr('methods.upiHint')} />
      </View>
      {(razorpay || bank || cod || manual || !!methods?.length) && (
        <View className="gap-2">
          <Label>{tr('methods.other')}</Label>
          {others}
        </View>
      )}
    </View>
  )
}
