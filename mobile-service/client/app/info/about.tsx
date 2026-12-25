import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck, Clock, Box, Users } from 'lucide-react-native'
import { ChevronRight } from '../../src/ui/dir-icons'
import { useTranslations } from 'use-intl'
import { Badge, Body, BodySmall, Button, Card, Heading, Screen, ScreenHeader, Subheading, Text, TintedIcon, Title } from '../../src/ui'
import Gradient from '../../src/components/account/Gradient'
import CategoryOffer from '../../src/components/info/CategoryOffer'
import { getAboutCategories } from '../../src/api/info'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { openHref } from '../../src/lib/links'
import { primary, status } from '../../src/theme'

// Mirror of controller-service app/(marketing)/about/page.tsx at the mobile breakpoint.

// i18n-keys: mobile.info.about.features.*
const FEATURES = [
  {
    id: 'quality',
    box: 'bg-primary-100 dark:bg-primary-900/30',
    tint: 'text-primary-600 dark:text-primary-400',
    icon: CircleCheck,
  },
  {
    id: 'support',
    box: 'bg-accent-100 dark:bg-accent-900/30',
    tint: 'text-accent-600 dark:text-accent-400',
    icon: Clock,
  },
  {
    id: 'range',
    box: 'bg-green-100 dark:bg-green-900/30',
    tint: 'text-green-600 dark:text-green-400',
    icon: Box,
  },
  {
    id: 'team',
    box: 'bg-purple-100 dark:bg-purple-900/30',
    tint: 'text-purple-600 dark:text-purple-400',
    icon: Users,
  },
]

export default function AboutScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.info')
  const { identity } = useStoreConfig()
  const { data: categories = [] } = useQuery({ queryKey: ['about-categories'], queryFn: getAboutCategories, staleTime: 120_000 })

  return (
    <Screen
      header={<ScreenHeader title={tr('about.title', { name: identity.name })} subtitle={tr('about.subtitle')} />}
      scrollProps={{ showsVerticalScrollIndicator: false }}
    >
      <Card className="mb-8 gap-8">
        <View>
          <Heading className="mb-4">{tr('about.who')}</Heading>
          <Body className="mb-4 text-foreground-secondary">{tr('about.p1', { name: identity.name })}</Body>
          <Body className="mb-4 text-foreground-secondary">{tr('about.p2')}</Body>
          <Body className="text-foreground-secondary">{tr('about.p3')}</Body>
        </View>

        <View>
          <Heading className="mb-4">{tr('about.why')}</Heading>
          <View className="gap-6">
            {FEATURES.map(f => (
              <View key={f.id} className="flex-row items-start gap-4">
                <View className={`h-12 w-12 shrink-0 items-center justify-center rounded-xl ${f.box}`}>
                  <TintedIcon icon={f.icon} size={24} className={f.tint} />
                </View>
                <View className="flex-1">
                  <Subheading className="mb-0.5">{tr(`about.features.${f.id}.title`)}</Subheading>
                  <BodySmall>{tr(`about.features.${f.id}.body`)}</BodySmall>
                </View>
              </View>
            ))}
          </View>
        </View>
      </Card>

      <Card className="mb-8">
        <View className="mb-2 flex-row flex-wrap items-center gap-3">
          <Heading>{tr('about.offer')}</Heading>
          <Badge tone="accent" label={tr('about.categories', { count: categories.length })} />
        </View>
        <BodySmall className="mb-6">{tr('about.offerSubtitle')}</BodySmall>
        <CategoryOffer categories={categories} />
        <Button
          className="mt-8"
          label={tr('about.viewAll')}
          trailing={<ChevronRight size={20} color={status.white} strokeWidth={2.2} />}
          onPress={() => router.push('/categories')}
        />
      </Card>

      <Card className="items-center overflow-hidden">
        <Gradient from={primary[600]} to={primary[800]} />
        <Title className="mb-3 text-center text-white">{tr('about.ready')}</Title>
        <Text className="mb-6 text-center text-base text-white/85">{tr('about.readyBody')}</Text>
        <View className="w-full gap-3">
          <Button label={tr('about.contact')} onPress={() => openHref(router, '/contact')} />
          <Button label={tr('about.browse')} variant="secondary" onPress={() => openHref(router, '/products')} />
        </View>
      </Card>
    </Screen>
  )
}
