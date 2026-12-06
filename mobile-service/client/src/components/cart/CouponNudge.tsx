import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Text, TextButton } from '../../ui'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import { getCouponNudge } from '../../api/cart'
import { money } from './lines'

// Mirror of controller-service components/visitor/cart/CouponNudge.tsx.
export default function CouponNudge({
  subtotal,
  signedIn,
  applying,
  onApply,
}: {
  subtotal: number
  signedIn: boolean
  applying: boolean
  onApply: (code: string) => void
}) {
  const router = useRouter()
  const tr = useTranslations('mobile.coupons')
  const amount = Math.round(subtotal * 100) / 100
  const [debounced, setDebounced] = useState(amount)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(amount), 300)
    return () => clearTimeout(t)
  }, [amount])

  const { data: nudge } = useQuery({
    queryKey: ['coupon-nudge', debounced],
    queryFn: () => getCouponNudge(debounced),
    enabled: debounced > 0,
    retry: false,
  })

  if (!nudge || amount <= 0) return null
  const strong = (chunks: ReactNode) => <Text className="font-semibold text-foreground">{chunks}</Text>
  const code = (chunks: ReactNode) => <Text className="font-bold text-accent-700 dark:text-accent-300" style={{ fontFamily: 'monospace' }}>{chunks}</Text>

  return (
    <View className="mt-2 flex-row items-center justify-between gap-3 rounded-field border border-dashed border-accent-300 bg-accent-50 px-3 py-2 dark:border-accent-700 dark:bg-accent-900/20">
      {nudge.shortfall > 0 ? (
        <Text className="flex-1 text-xs text-foreground-secondary">
          {tr.rich('nudge.unlock', { amount: money(nudge.shortfall), code: nudge.code, saving: money(nudge.saving), strong, mono: code })}
        </Text>
      ) : (
        <>
          <Text className="flex-1 text-xs text-foreground-secondary">
            {tr.rich('nudge.use', { code: nudge.code, saving: money(nudge.saving), strong, mono: code })}
          </Text>
          {signedIn ? (
            <TextButton
              label={applying ? tr('applying') : tr('apply')}
              accessibilityLabel={tr('applyA11y', { code: nudge.code })}
              onPress={() => onApply(nudge.code)}
              disabled={applying}
              className="shrink-0 self-center"
            />
          ) : (
            <TextButton label={tr('logInToApply')} onPress={() => router.push('/(auth)/login')} className="shrink-0 self-center" />
          )}
        </>
      )}
    </View>
  )
}
