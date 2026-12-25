import { View } from 'react-native'
import { Image } from 'expo-image'
import { useRouter, type Href } from 'expo-router'
import { useColorScheme } from 'nativewind'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import {
  Bell, Building2, FileText, Gift, Heart, ImageOff, MapPin, MonitorSmartphone, Package, Receipt, Repeat, Search, Trash2, User,
  UserPlus,
} from 'lucide-react-native'
import { LogIn, LogOut } from '../../src/ui/dir-icons'
import { clearSearchHistory, getDashboard, getSearchHistory } from '../../src/api/account'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { openHref } from '../../src/lib/links'
import { appVersionLabel } from '../../src/lib/appVersion'
import { fmtDate, money } from '../../src/lib/format'
import { accent, useTokens } from '../../src/theme'
import Gradient from '../../src/components/account/Gradient'
import AppLanguage from '../../src/components/account/AppLanguage'
import BuyAgainRow from '../../src/components/account/BuyAgainRow'
import { DobNudge, useDobNudge } from '../../src/components/account/ProfileCard'
import { orderStatusLabel } from '../../src/components/account/ui'
import { StoreSwitch } from '../../src/components/layout/StoreSwitch'
import { townLine } from '../../src/lib/addressLines'
import { useStoreIsIndia, useStoreRegion } from '../../src/stores/regionStore'
import { useAccountNavItems, useAccountUser, useBusiness, useSignOut } from '../../src/components/account/hooks'
import {
  Badge, BodySmall, Button, Card, Chip, ChipGroup, EmptyState, IconButton, ListGroup, ListRow, Screen, ScreenHeader, Section, statusTone, Text,
  Title, type IconComponent,
} from '../../src/ui'
import { ltr } from '../../src/i18n/bidi'

// The account hub: the storefront's account page (controller-service app/(storefront)/account/page.tsx) as
// a hero and lists of rows into each account screen.

// The dashboard colours fewer statuses than the orders page.
const DASH_TONE_KEYS = ['pending', 'confirmed', 'shipped', 'out_for_delivery', 'delivered', 'granted', 'cancelled', 'cancel_requested', 'return_requested', 'returned']
const dashTone = (s: string) => (DASH_TONE_KEYS.includes(s) ? statusTone(s) : 'neutral')

// The rows each nav item gets (useAccountNavItems decides which ones a user sees).
// i18n-keys: mobile.accountHome.rows.*
const ROWS: Record<string, { icon: IconComponent; route: Href; sub?: string; group: 'shop' | 'account'; tab?: boolean }> = {
  '/account/orders': { icon: Package, route: '/orders', sub: 'orders', group: 'shop' },
  '/account/subscriptions': { icon: Repeat, route: '/account/subscriptions', group: 'shop' },
  '/account/transactions': { icon: Receipt, route: '/account/transactions', sub: 'transactions', group: 'shop' },
  '/wishlist': { icon: Heart, route: '/(tabs)/wishlist', group: 'shop', tab: true },
  '/account': { icon: User, route: '/account/profile', group: 'account' },
  '/account/addresses': { icon: MapPin, route: '/account/addresses', group: 'account' },
  '/account/rewards': { icon: Gift, route: '/account/rewards', sub: 'rewards', group: 'account' },
  '/account/referrals': { icon: UserPlus, route: '/account/referrals', sub: 'referrals', group: 'account' },
  '/account/quotes': { icon: FileText, route: '/account/quotes', sub: 'quotes', group: 'shop' },
  '/account/sessions': { icon: MonitorSmartphone, route: '/account/sessions', sub: 'sessions', group: 'account' },
}

/** The business portal's company details: read-only, changed through support. */
function CompanyCard() {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.accountHome')
  const { profile } = useBusiness()
  const isIndia = useStoreIsIndia()
  if (!profile) return null
  const rows = [
    [isIndia ? 'GSTIN' : tr('company.taxId'), profile.gstNumber],
    [tr('company.industry'), profile.industry],
    [tr('company.address'), profile.businessAddress],
  ].filter((r): r is [string, string] => !!r[1])
  return (
    <Card className="mb-6 gap-3">
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-xl bg-accent-50 dark:bg-accent-900/30">
          <Building2 size={20} color={t.accent500} />
        </View>
        <View className="flex-1">
          <Text className="font-semibold text-foreground" numberOfLines={2}>
            {profile.companyName || tr('company.fallbackName')}
          </Text>
          <Text className="text-xs text-foreground-muted">{tr('company.account')}</Text>
        </View>
        <Badge label={tr('company.approved')} tone="success" size="sm" />
      </View>
      {rows.map(([label, value]) => (
        <View key={label} className="flex-row gap-3">
          <Text className="w-20 text-sm text-foreground-muted">{label}</Text>
          <Text className="flex-1 text-sm text-foreground" selectable>
            {value}
          </Text>
        </View>
      ))}
      <Text className="text-xs text-foreground-muted">
        {tr.rich('company.change', {
          link: chunks => (
            <Text accessibilityRole="link" className="font-semibold text-accent-600 dark:text-accent-400" onPress={() => router.push('/info/support')}>
              {chunks}
            </Text>
          ),
        })}
      </Text>
    </Card>
  )
}

// A top-level page: back goes home.
function TopHeader() {
  const router = useRouter()
  const tr = useTranslations('mobile.accountHome')
  return <ScreenHeader title={tr('title')} onBack={() => router.navigate('/(tabs)')} />
}

function SignedOut() {
  const router = useRouter()
  const tr = useTranslations('mobile.accountHome')
  const config = useStoreConfig()
  return (
    <Screen header={<TopHeader />} mode="none">
      <View className="flex-1 justify-center px-4">
        <Card elevation="overlay" className="items-center">
          <Title className="text-center">{tr('signedOut.title')}</Title>
          <BodySmall className="mt-2 text-center">{tr('signedOut.body', { store: config.identity.name || 'Jeffi Stores' })}</BodySmall>
          <View className="mt-6 self-stretch">
            <Button label={tr('signedOut.signIn')} icon={LogIn} onPress={() => router.push('/(auth)/login')} />
          </View>
          <Text className="mt-5 text-center text-sm text-foreground-secondary">
            {tr.rich('signedOut.noAccount', {
              link: chunks => (
                <Text accessibilityRole="link" className="font-semibold text-accent-600 dark:text-accent-400" onPress={() => router.push('/(auth)/signup')}>
                  {chunks}
                </Text>
              ),
            })}
          </Text>
        </Card>
        <ListGroup className="mt-4">
          <AppLanguage />
        </ListGroup>
        <AppVersionLine />
      </View>
    </Screen>
  )
}

/** The running build, for support: "Version 1.0.0 (23) · u1a2b3c4d". */
function AppVersionLine() {
  const tr = useTranslations('mobile.accountHome')
  return <Text className="mt-4 text-center text-xs text-foreground-muted">{tr('version', { version: appVersionLabel() })}</Text>
}

export default function AccountScreen() {
  const router = useRouter()
  const t = useTokens()
  const tr = useTranslations('mobile.accountHome')
  const common = useTranslations('common')
  const qc = useQueryClient()
  const { colorScheme } = useColorScheme()
  const dark = colorScheme === 'dark'
  const user = useAccountUser()
  const signOut = useSignOut()
  const navItems = useAccountNavItems()
  const { isBusiness } = useBusiness()
  const nudge = useDobNudge()
  const isIndia = useStoreIsIndia()
  const storeCountry = useStoreRegion().country

  const { data: dashboard } = useQuery({ queryKey: ['account-dashboard', user?.id ?? null], queryFn: getDashboard, enabled: !!user })
  const historyKey = ['search-history', user?.id ?? null]
  const { data: searchHistory = [] } = useQuery({ queryKey: historyKey, queryFn: getSearchHistory, enabled: !!user })

  if (!user) return <SignedOut />

  // i18n-keys: mobile.accountHome.status.*
  const dashLabel = (s: string) => (tr.has(`status.${s}`) ? tr(`status.${s}`) : orderStatusLabel(s))

  const spent = dashboard ? money(dashboard.stats.total_spent, 'whole') : '—'
  const addr = dashboard?.defaultAddress
  // Abroad the number is saved whole (E.164).
  const phone = user.phone ? (!isIndia || user.phone.startsWith('+91') ? user.phone : `+91 ${user.phone}`) : null
  const subtitles: Record<string, string | undefined> = {
    '/account': phone ?? tr('profileHint'),
    '/account/addresses': dashboard ? (addr ? `${addr.full_name} · ${isIndia ? `${addr.city} ${addr.postal_code}` : townLine(addr, storeCountry)}` : tr('noAddress')) : undefined,
  }
  const rows = (group: 'shop' | 'account') =>
    navItems
      .filter(item => ROWS[item.href]?.group === group)
      .map(item => {
        const row = ROWS[item.href]
        return (
          <ListRow
            key={item.href}
            title={item.label}
            subtitle={subtitles[item.href] ?? (row.sub ? tr(`rows.${row.sub}`) : undefined)}
            icon={row.icon}
            value={item.href === '/wishlist' && dashboard?.wishlistCount ? String(dashboard.wishlistCount) : undefined}
            onPress={() => (row.tab ? router.navigate(row.route) : router.push(row.route))}
          />
        )
      })

  return (
    <Screen header={<TopHeader />} padded={false} scrollProps={{ showsVerticalScrollIndicator: false }}>
      {/* Hero; -mt-4 cancels Screen's top padding so the band meets the header */}
      <View className="-mt-4 px-4 pb-6 pt-6">
        <Gradient from={dark ? accent[700] : accent[600]} to={dark ? accent[600] : accent[500]} />
        <View className="flex-row items-center gap-4">
          <View className="h-16 w-16 overflow-hidden rounded-2xl">
            {user.avatarUrl ? (
              <Image source={{ uri: user.avatarUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
            ) : (
              <View className="h-full w-full items-center justify-center bg-white/20">
                <Text className="text-2xl font-bold text-white">{user.firstName?.[0]?.toUpperCase() || 'U'}</Text>
              </View>
            )}
          </View>
          <View className="flex-1">
            <Text className="font-display text-xl font-extrabold leading-7 text-white" numberOfLines={1}>
              {user.firstName} {user.lastName}
            </Text>
            <Text className="text-sm text-white/75" numberOfLines={1}>
              {isBusiness && user.companyName ? user.companyName : user.email}
            </Text>
          </View>
          <IconButton icon={LogOut} label={tr('signOut')} variant="overlay" onPress={signOut} />
        </View>
        <View className="mt-5 flex-row gap-2">
          {[
            { value: String(dashboard?.stats.total_orders ?? '—'), label: tr('totalOrders') },
            { value: spent, label: tr('totalSpent') },
            { value: String(dashboard?.stats.active_orders ?? '—'), label: common('status.active') },
          ].map(s => (
            <View key={s.label} className="flex-1 items-center rounded-2xl bg-white/15 px-2 py-3">
              <Text className="text-lg font-bold text-white" numberOfLines={1} adjustsFontSizeToFit>
                {s.value}
              </Text>
              <Text className="mt-0.5 text-[11px] font-medium text-white/75">{s.label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Spacing comes from each block's mb-6 (Section has its own). */}
      <View className="px-4 pt-5">
        {nudge.show ? <DobNudge className="mb-6" onAdd={() => router.push('/account/profile')} onDismiss={nudge.dismiss} /> : null}
        <StoreSwitch className="mb-6" />
        {isBusiness ? <CompanyCard /> : null}

        <ListGroup title={tr('shopping')} className="mb-6">
          {rows('shop')}
        </ListGroup>
        <ListGroup title={tr('yourAccount')} className="mb-6">
          {rows('account')}
          <ListRow title={tr('notifications')} subtitle={tr('notificationsSubtitle')} icon={Bell} onPress={() => router.push('/account/notifications')} />
          <AppLanguage />
        </ListGroup>

        <Section title={tr('recentOrders')} actionLabel={common('actions.viewAll')} onAction={() => router.push('/orders')} gutter={false}>
          {!dashboard || dashboard.recentOrders.length === 0 ? (
            <Card padded={false}>
              <EmptyState
                icon={Package}
                title={tr('noOrders')}
                actionLabel={tr('startShopping')}
                onAction={() => router.navigate('/(tabs)/products')}
              />
            </Card>
          ) : (
            <ListGroup>
              {dashboard.recentOrders.map(order => (
                <ListRow
                  key={order.id}
                  title={
                    order.items.length > 1
                      ? tr('moreItems', { name: order.items[0]?.product_name ?? '', count: order.items.length - 1 })
                      : (order.items[0]?.product_name ?? '')
                  }
                  subtitle={`${ltr(`#${order.order_number}`)} · ${fmtDate(order.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}`}
                  chevron={false}
                  onPress={() => router.push(`/orders/${order.id}`)}
                  leading={
                    <View className="flex-row">
                      {order.items.slice(0, 3).map((item, i) => (
                        <View
                          key={i}
                          className="h-10 w-10 items-center justify-center overflow-hidden rounded-lg border-2 border-surface-elevated bg-surface"
                          style={{ marginLeft: i === 0 ? 0 : -12 }}
                        >
                          {item.thumbnail_url ? (
                            <Image source={{ uri: item.thumbnail_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                          ) : (
                            <ImageOff size={18} color={t.foregroundMuted} />
                          )}
                        </View>
                      ))}
                    </View>
                  }
                  trailing={
                    <View className="items-end gap-1">
                      <Text className="text-sm font-semibold text-foreground">{money(order.total_amount, 'loose')}</Text>
                      <Badge label={dashLabel(order.status)} tone={dashTone(order.status)} size="sm" />
                    </View>
                  }
                />
              ))}
            </ListGroup>
          )}
        </Section>

        {searchHistory.length > 0 && (
          <Section
            title={tr('recentSearches')}
            actionLabel={tr('clearAll')}
            onAction={() => {
              clearSearchHistory()
              qc.setQueryData(historyKey, [])
            }}
            gutter={false}
          >
            <ChipGroup>
              {searchHistory.map(q => (
                <Chip key={q} size="sm" icon={Search} label={q} onPress={() => openHref(router, `/products?search=${encodeURIComponent(q)}`)} />
              ))}
            </ChipGroup>
          </Section>
        )}

        <BuyAgainRow />

        <ListGroup>
          <ListRow title={tr('signOutRow')} icon={LogOut} destructive chevron={false} onPress={signOut} />
          {/* Business accounts are closed through support, as on the web portal. */}
          {!isBusiness && <ListRow title={tr('deleteAccount')} icon={Trash2} onPress={() => router.push('/account/delete')} />}
        </ListGroup>
        <AppVersionLine />
      </View>
    </Screen>
  )
}
