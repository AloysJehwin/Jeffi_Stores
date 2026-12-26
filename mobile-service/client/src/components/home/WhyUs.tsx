import { View } from 'react-native'
import { Card, Overline, Text } from '../../ui'
import { useColorScheme } from 'nativewind'
import { useTranslations } from 'use-intl'
import { useStoreIsIndia } from '../../stores/regionStore'
import { IconByName } from './Benefits'
import { accent, primary, secondary } from '../../theme'
import type { SectionProps } from '../../types/home'

// Mirror of controller-service components/visitor/home/WhyUs.tsx.

interface WhyUsItem {
  icon: string
  title: string
  desc: string
  color: string
}

const ICON_BG = {
  primary: 'bg-primary-100 dark:bg-primary-900/30',
  accent: 'bg-accent-100 dark:bg-accent-900/30',
  secondary: 'bg-secondary-100 dark:bg-secondary-800/50',
}

export default function WhyUs({ section }: SectionProps) {
  const tr = useTranslations('mobile.home.whyUs')
  const isIndia = useStoreIsIndia()
  const { colorScheme } = useColorScheme()
  const dark = colorScheme === 'dark'
  const items = section.items as WhyUsItem[] | null
  const tiles: WhyUsItem[] =
    items && items.length > 0
      ? items
      : [
          { icon: 'Zap', title: tr('delivery.title'), desc: isIndia ? tr('delivery.desc') : tr('delivery.descAbroad'), color: 'primary' },
          { icon: 'Boxes', title: tr('range.title'), desc: tr('range.desc'), color: 'accent' },
          { icon: 'Clock', title: tr('support.title'), desc: tr('support.desc'), color: 'secondary' },
        ]

  // text-{c}-600 dark:text-{c}-400
  const iconColor = (c: string) => {
    const scale = c === 'primary' ? primary : c === 'accent' ? accent : secondary
    return dark ? scale[400] : scale[600]
  }

  return (
    <View className="bg-surface-secondary px-4 py-12">
      <View className="mb-10 items-center">
        <Overline className="mb-2 text-center text-primary-500" style={{ letterSpacing: 2 }}>
          {section.copy.eyebrow || tr('eyebrow')}
        </Overline>
        <Text accessibilityRole="header" className="text-center font-display text-2xl font-extrabold tracking-tight text-foreground">
          {section.copy.title || tr('title')}
        </Text>
      </View>

      <View className="gap-4">
        {tiles.map(item => (
          <Card key={item.title} padded={false} className="relative overflow-hidden p-6">
            <View
              className={`mb-5 h-12 w-12 items-center justify-center rounded-xl ${
                item.color === 'primary' ? ICON_BG.primary : item.color === 'accent' ? ICON_BG.accent : ICON_BG.secondary
              }`}
            >
              <IconByName name={item.icon} size={24} color={iconColor(item.color)} />
            </View>
            <Text accessibilityRole="header" className="mb-2 font-display text-lg font-extrabold text-foreground">{item.title}</Text>
            <Text className="text-sm leading-relaxed text-foreground-secondary">{item.desc}</Text>
          </Card>
        ))}
      </View>
    </View>
  )
}
