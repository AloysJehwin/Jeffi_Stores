import { useRouter } from 'expo-router'
import { useTranslations } from 'use-intl'
import { priceNote } from '@jeffi/i18n'
import { useStoreConfig } from '../hooks/useStoreConfig'
import { useStoreRegion } from '../stores/regionStore'
import { Text } from '../ui'

/**
 * Beside a price of a store abroad: that it holds the tax, or with `onTop` that checkout adds it, and in Europe that
 * delivery is extra, linked to the shipping policy. `digital` goods aren't delivered; `plain` leaves the link out, inside a card.
 */
export default function TaxNote({ className, onTop = false, digital = false, plain = false }: { className?: string; onTop?: boolean; digital?: boolean; plain?: boolean }) {
  const t = useTranslations('common.tax')
  const router = useRouter()
  const { deliveryExtra } = useStoreConfig()
  const note = priceNote(useStoreRegion(), { onTop, delivery: !!deliveryExtra && !digital })
  if (!note) return null
  return (
    <Text className={className}>
      {t.rich(note, {
        link: words =>
          plain ? words : (
            <Text accessibilityRole="link" className="underline" onPress={() => router.push('/legal/shipping-policy')}>
              {words}
            </Text>
          ),
      })}
    </Text>
  )
}
