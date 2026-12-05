import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'
import { Text, useMotion } from '../../ui'
import ProductCard from '../product/ProductCard'
import { Grid, SectionHeading } from './layout'
import { useOnScreen } from './scroll-context'
import type { HomeSection, SectionProps } from '../../types/home'

// Mirror of controller-service components/visitor/home/DealOfTheDay.tsx (+ DealCountdown).

const pad = (n: number) => String(n).padStart(2, '0')

export function DealCountdown({ endsAt }: { endsAt: string }) {
  const tr = useTranslations('mobile.home.deal')
  const target = Date.parse(endsAt)
  const [ms, setMs] = useState<number | null>(() => (Number.isFinite(target) ? Math.max(0, target - Date.now()) : null))
  // With reduced motion the seconds don't tick; the minutes update.
  const { animate } = useMotion()
  // Ticks only while on screen with its tab focused: a re-render every second otherwise lands mid-scroll.
  const { ref, onLayout, onScreen } = useOnScreen()

  useEffect(() => {
    if (!Number.isFinite(target) || !onScreen) return
    const tick = () => {
      const left = Math.max(0, target - Date.now())
      setMs(left)
      if (left <= 0) clearInterval(id)
    }
    const id = setInterval(tick, animate ? 1000 : 60_000)
    tick()
    return () => clearInterval(id)
  }, [target, animate, onScreen])

  if (ms == null || ms <= 0) return null

  const total = Math.floor(ms / 1000)
  const days = Math.floor(total / 86400)
  // i18n-keys: mobile.home.deal.*
  const parts = [
    ...(days > 0 ? [{ id: 'days', value: pad(days) }] : []),
    { id: 'hrs', value: pad(Math.floor((total % 86400) / 3600)) },
    { id: 'min', value: pad(Math.floor((total % 3600) / 60)) },
    ...(animate ? [{ id: 'sec', value: pad(total % 60) }] : []),
  ]
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const spoken = days > 0 ? tr('endsInDays', { days, hours, minutes }) : tr('endsInHours', { hours, minutes })

  return (
    <Animated.View
      ref={ref}
      onLayout={onLayout}
      collapsable={false}
      className="flex-row items-center gap-1.5"
      accessible
      accessibilityRole="timer"
      accessibilityLabel={spoken}
    >
      {parts.map(part => (
        <View key={part.id} className="min-w-[2.5rem] items-center rounded-lg bg-primary-500 px-2 py-1">
          <Text className="text-sm font-black leading-none text-white" style={{ fontVariant: ['tabular-nums'] }}>
            {part.value}
          </Text>
          <Text className="mt-0.5 text-[11px] font-bold uppercase leading-none text-white opacity-80" style={{ letterSpacing: 0.45 }}>
            {tr(part.id)}
          </Text>
        </View>
      ))}
    </Animated.View>
  )
}

function dealEndsAt(section: HomeSection): string | null {
  const raw = section.config?.countdownEndsAt
  return typeof raw === 'string' && Date.parse(raw) > Date.now() ? raw : null
}

/** The heading row; the home feed renders the cards below it as ProductPair rows. */
export function DealHead({ section, className = 'bg-surface-secondary px-4 pt-12' }: { section: HomeSection; className?: string }) {
  const tr = useTranslations('mobile.home.deal')
  const endsAt = dealEndsAt(section)
  return (
    <View className={className}>
      <View className="mb-7 flex-row items-end justify-between gap-4">
        <SectionHeading
          eyebrow={section.copy.eyebrow ?? tr('eyebrow')}
          title={section.copy.title ?? tr('title')}
          eyebrowClassName="text-primary-500"
          barClassName="bg-primary-500"
          className="shrink"
        />
        {endsAt ? <DealCountdown endsAt={endsAt} /> : null}
      </View>
    </View>
  )
}

export default function DealOfTheDay({ section, data }: SectionProps) {
  const products = data.dealOfTheDay
  if (products.length === 0) return null

  return (
    <View className="bg-surface-secondary px-4 py-12">
      <DealHead section={section} className="" />
      <Grid cols={2} gap={12}>
        {products.map(product => (
          <ProductCard key={product.id} product={product} />
        ))}
      </Grid>
    </View>
  )
}
