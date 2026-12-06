import { Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Bot, Mail, MapPin, MessageSquare, Phone } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { BodySmall, Button, Caption, Card, ListGroup, ListRow, Screen, ScreenHeader, Subheading, Text, Title } from '../../src/ui'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { useAuthStore } from '../../src/stores/authStore'
import { openHref } from '../../src/lib/links'
import { primary } from '../../src/theme'

// Mirror of controller-service app/(marketing)/support/page.tsx at the mobile breakpoint.

// i18n-keys: mobile.support.links.*
const QUICK_LINKS = [
  { id: 'orders', href: '/account/orders' }, // web /orders redirects here
  { id: 'account', href: '/account' },
  { id: 'wishlist', href: '/wishlist' },
  { id: 'products', href: '/products' },
  { id: 'categories', href: '/categories' },
  { id: 'about', href: '/about' },
]

// i18n-keys: mobile.legal.links.*
const LEGAL_LINKS = [
  { id: 'privacy', href: '/legal/privacy-policy' },
  { id: 'terms', href: '/legal/terms-and-conditions' },
  { id: 'returns', href: '/legal/return-refund-policy' },
  { id: 'shipping', href: '/legal/shipping-policy' },
  { id: 'cancellation', href: '/legal/cancellation-policy' },
  { id: 'warranty', href: '/legal/warranty-policy' },
  { id: 'faq', href: '/legal/faq' },
  { id: 'grievance', href: '/legal/grievance-redressal' },
]

// i18n-keys: mobile.support.hours.*
const HOURS = [
  { day: 'weekdays', time: 'weekdayTime', closed: false },
  { day: 'saturday', time: 'saturdayTime', closed: false },
  { day: 'sunday', time: 'closed', closed: true },
]

function LinkCard({ title, links }: { title: string; links: Array<{ label: string; href: string }> }) {
  const router = useRouter()
  return (
    <ListGroup title={title}>
      {links.map(link => (
        <ListRow key={link.href} title={link.label} onPress={() => openHref(router, link.href)} />
      ))}
    </ListGroup>
  )
}

export default function SupportScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.support')
  const trLegal = useTranslations('mobile.legal')
  const { identity } = useStoreConfig()
  const { user, isLoading } = useAuthStore()

  return (
    <Screen header={<ScreenHeader title={tr('title')} />} scrollProps={{ showsVerticalScrollIndicator: false }}>
      <View className="mb-6">
        <Title>{tr('heading')}</Title>
        <BodySmall className="mt-1.5">{tr('intro')}</BodySmall>
      </View>

      <Card className="mb-8">
        <View className="flex-row items-start gap-3">
          <View className="h-11 w-11 items-center justify-center rounded-full bg-primary-100 dark:bg-primary-900/30">
            <Bot size={22} color={primary[500]} />
          </View>
          <View className="flex-1">
            <Subheading>{tr('chatTitle')}</Subheading>
            <BodySmall className="mt-0.5">{tr('chatBody')}</BodySmall>
          </View>
        </View>
        {isLoading ? null : (
          <Button
            className="mt-4"
            size="md"
            icon={MessageSquare}
            label={user ? tr('openChat') : tr('signInToChat')}
            onPress={() => (user ? router.push('/info/support-chat') : openHref(router, '/login'))}
          />
        )}
      </Card>

      <View className="mb-8 gap-6">
        <ListGroup title={tr('contact')}>
          <ListRow icon={Phone} title={identity.phone} subtitle={tr('phone')} chevron={false} onPress={() => Linking.openURL(`tel:${identity.phone}`)} />
          <ListRow icon={Mail} title={identity.email} subtitle={tr('email')} chevron={false} onPress={() => Linking.openURL(`mailto:${identity.email}`)} />
          <ListRow icon={MapPin} title={tr('address')} subtitle="Sanjay Gandhi Chowk, Station Road, Raipur, CG 490092" />
          <View className="px-4 py-3">
            <Caption className="mb-1.5">{tr('hoursTitle')}</Caption>
            <View className="gap-1">
              {HOURS.map(h => (
                <View key={h.day} className="flex-row justify-between">
                  <Text className="text-[13px] text-foreground-secondary">{tr(`hours.${h.day}`)}</Text>
                  <Text className={h.closed ? 'text-[13px] font-medium text-red-600 dark:text-red-400' : 'text-[13px] font-medium text-foreground'}>{tr(`hours.${h.time}`)}</Text>
                </View>
              ))}
            </View>
          </View>
        </ListGroup>

        <LinkCard title={tr('quickLinks')} links={QUICK_LINKS.map(l => ({ label: tr(`links.${l.id}`), href: l.href }))} />
        <LinkCard title={tr('legalTitle')} links={LEGAL_LINKS.map(l => ({ label: trLegal(`links.${l.id}`), href: l.href }))} />
      </View>
    </Screen>
  )
}
