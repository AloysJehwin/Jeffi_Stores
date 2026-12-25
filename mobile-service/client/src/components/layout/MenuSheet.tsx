import { useEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import { Linking, Pressable, View } from 'react-native'
import { Image } from 'expo-image'
import { usePathname, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import {
  Bell, BellRing, Briefcase, Building2, CircleUser, FilePlus2, FileText, GitCompareArrows, Heart, House, Info, LayoutGrid, LifeBuoy,
  Mail, MonitorSmartphone, Moon, Package, RotateCcw, Scale, ShoppingBag, ShoppingCart, Smartphone, Sun, Tag, UserPlus, X,
} from 'lucide-react-native'
import { LogIn, LogOut, Undo2 } from '../../ui/dir-icons'
import { logout } from '../../api/auth'
import { getWishlist } from '../../api/wishlist'
import { useStoreConfig } from '../../hooks/useStoreConfig'
import { useUnreadCount } from '../../hooks/useNotifications'
import { sitePageUrl } from '../../lib/links'
import { useCartStore } from '../../stores/cartStore'
import { useAuthStore } from '../../stores/authStore'
import { useIsEuropeanStore } from '../../stores/regionStore'
import { useThemeStore, type ThemePreference } from '../../stores/themeStore'
import { useBusiness } from '../account/hooks'
import { useTokens } from '../../theme'
import {
  Badge, IconButton, ListGroup, ListRow, ModalSheet, Text, cn, elevationClass, haptic, useElevation, type IconComponent,
} from '../../ui'
import { StoreLogo } from './StoreLogo'
import { StoreSwitch } from './StoreSwitch'

// The site menu as a sheet: account, shop, cart and wishlist, help pages, theme, sign out.

/** Runs `run` once the sheet has slid away (its content unmounts then). */
function AfterClose({ run }: { run: () => void }) {
  const ref = useRef(run)
  ref.current = run
  useEffect(() => () => ref.current(), [])
  return null
}

// i18n-keys: mobile.menu.theme.*
const THEMES: { value: ThemePreference; icon: IconComponent }[] = [
  { value: 'system', icon: Smartphone },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
]

function ThemePicker() {
  const t = useTokens()
  const tr = useTranslations('mobile.menu')
  const common = useTranslations('common')
  const shadow = useElevation('raised')
  const preference = useThemeStore(s => s.preference)
  const setPreference = useThemeStore(s => s.setPreference)
  return (
    <View className="px-4 py-3" accessibilityRole="radiogroup" accessibilityLabel={common('theme.label')}>
      <View className="flex-row gap-1 rounded-2xl bg-surface-secondary p-1">
        {THEMES.map(({ value, icon: Icon }) => {
          const on = preference === value
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={tr(`theme.${value}Label`)}
              onPress={() => {
                if (on) return
                haptic.select()
                setPreference(value)
              }}
              style={on ? shadow : undefined}
              className={cn('min-h-[40px] flex-1 flex-row items-center justify-center gap-1.5 rounded-xl', on && cn('bg-surface-elevated', elevationClass('raised')))}
            >
              <Icon size={16} color={on ? t.accent600 : t.foregroundSecondary} />
              <Text className={cn('text-sm font-semibold', on ? 'text-foreground' : 'text-foreground-secondary')}>{tr(`theme.${value}`)}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

export function MenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const tr = useTranslations('mobile.menu')
  const nav = useTranslations('mobile.nav')
  const common = useTranslations('common')
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const qc = useQueryClient()
  const { identity } = useStoreConfig()
  const cartCount = useCartStore(s => s.count)
  const resetCart = useCartStore(s => s.reset)
  const user = useAuthStore(s => s.user)
  const clearAuth = useAuthStore(s => s.clearAuth)
  const business = useBusiness()

  const { data: wishlist } = useQuery({ queryKey: ['wishlist'], queryFn: getWishlist, enabled: !!user, staleTime: 60_000 })
  const wishlistCount = user ? wishlist?.length ?? 0 : 0
  const unread = useUnreadCount().count
  const europe = useIsEuropeanStore()

  // Navigation waits until the sheet is gone, so modal routes (sign in) never open under it.
  const pending = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (open) pending.current = null
  }, [open])
  const go = (action: () => void) => {
    pending.current = action
    onClose()
  }
  const flush = () => {
    const action = pending.current
    pending.current = null
    action?.()
  }

  const handleLogout = async () => {
    await logout()
    await clearAuth()
    resetCart()
    qc.clear()
  }

  // `path` is the app route, for the active highlight.
  const row = (title: string, icon: IconComponent, path: string, open: () => void, extra?: { trailing?: ReactNode }) => {
    const active = pathname === path
    return (
      <ListRow
        key={path}
        title={title}
        icon={icon}
        iconTone={active ? 'accent' : 'neutral'}
        trailing={extra?.trailing}
        onPress={() => go(open)}
      />
    )
  }

  const avatarUrl = (user as { avatarUrl?: string | null } | null)?.avatarUrl

  return (
    <ModalSheet open={open} onClose={onClose}>
      <AfterClose run={flush} />

      <View className="mb-4 flex-row items-center gap-3 pt-1">
        <Pressable
          onPress={() => go(() => router.navigate('/(tabs)'))}
          className="flex-1 flex-row items-center gap-2"
          accessibilityRole="link"
          accessibilityLabel={nav('homeLink', { name: identity.name })}
        >
          <StoreLogo uri={identity.logoUrl} name={identity.name} size={40} />
          <Text className="font-display text-lg font-extrabold text-secondary-500 dark:text-primary-400 shrink" numberOfLines={1}>
            {identity.name}
          </Text>
        </Pressable>
        <IconButton icon={X} label={tr('close')} variant="tinted" size="sm" onPress={onClose} />
      </View>

      <View className="gap-5">
        <StoreSwitch defer={go} />
        {user ? (
          <ListGroup>
            <ListRow
              key="me"
              title={`${user.firstName} ${user.lastName}`.trim()}
              subtitle={business.isBusiness && business.profile?.companyName ? business.profile.companyName : user.email}
              leading={
                <View className="h-10 w-10 overflow-hidden rounded-full">
                  {avatarUrl ? (
                    <Image source={{ uri: avatarUrl }} contentFit="cover" style={{ width: 40, height: 40 }} />
                  ) : (
                    <View className="h-full w-full items-center justify-center bg-accent-500">
                      <Text className="font-semibold text-white">
                        {`${user.firstName?.charAt(0) ?? ''}${user.lastName?.charAt(0) || ''}`.toUpperCase()}
                      </Text>
                    </View>
                  )}
                </View>
              }
            />
            {row(tr('myAccount'), CircleUser, '/account', () => router.navigate('/(tabs)/account'))}
            {row(tr('myOrders'), Package, '/orders', () => router.push('/orders'))}
            {row(tr('notifications'), Bell, '/notifications', () => router.push('/notifications'), {
              trailing: unread > 0 ? <Badge label={unread > 99 ? '99+' : String(unread)} tone="accent" solid size="sm" /> : null,
            })}
            {row(tr('notificationSettings'), BellRing, '/account/notifications', () => router.push('/account/notifications'))}
          </ListGroup>
        ) : (
          <ListGroup>
            <ListRow key="login" title={tr('signIn')} icon={LogIn} iconTone="accent" onPress={() => go(() => router.push('/(auth)/login'))} />
            <ListRow key="signup" title={tr('createAccount')} icon={UserPlus} onPress={() => go(() => router.push('/(auth)/signup'))} />
            <ListRow key="business" title={tr('businessSignIn')} icon={Briefcase} onPress={() => go(() => router.push('/(auth)/business-login'))} />
            {row(tr('notificationSettings'), BellRing, '/account/notifications', () => router.push('/account/notifications'))}
          </ListGroup>
        )}

        {business.approved ? (
          <ListGroup title={tr('business')}>
            {row(tr('myQuotes'), FileText, '/account/quotes', () => router.push('/account/quotes'))}
            {row(tr('newQuote'), FilePlus2, '/account/quotes/new', () => router.push('/account/quotes/new'))}
            {row(tr('company'), Building2, '/account', () => router.navigate('/(tabs)/account'))}
            {row(tr('devices'), MonitorSmartphone, '/account/sessions', () => router.push('/account/sessions'))}
          </ListGroup>
        ) : null}

        <ListGroup title={tr('shop')}>
          {row(tr('home'), House, '/', () => router.navigate('/(tabs)'))}
          {row(tr('products'), ShoppingBag, '/products', () => router.navigate('/(tabs)/products'))}
          {row(tr('categories'), LayoutGrid, '/categories', () => router.push('/categories'))}
          {row(tr('brands'), Tag, '/brands', () => router.push('/brands'))}
          {row(tr('compare'), GitCompareArrows, '/compare', () => router.push('/compare'))}
        </ListGroup>

        <ListGroup title={tr('cartAndWishlist')}>
          {row(tr('cart'), ShoppingCart, '/cart', () => router.navigate('/(tabs)/cart'), {
            trailing: cartCount > 0 ? <Badge label={String(cartCount)} tone="accent" solid size="sm" /> : null,
          })}
          {row(tr('wishlist'), Heart, '/wishlist', () => router.navigate('/(tabs)/wishlist'), {
            trailing: wishlistCount > 0 ? <Badge label={String(wishlistCount)} tone="danger" solid size="sm" /> : null,
          })}
        </ListGroup>

        <ListGroup title={tr('help')}>
          {row(tr('about'), Info, '/info/about', () => router.push('/info/about'))}
          {row(tr('contact'), Mail, '/info/contact', () => router.push('/info/contact'))}
          {row(tr('support'), LifeBuoy, '/info/support', () => router.push('/info/support'))}
          {row(tr('returnPolicy'), RotateCcw, '/info/return-policy', () => router.push('/info/return-policy'))}
          {row(tr('legal'), FileText, '/legal', () => router.push('/legal'))}
          {/* A store in Europe: the withdrawal button (the web's form) and the legal notice, as at the foot of the web shop. */}
          {europe ? row(tr('withdrawal'), Undo2, '/withdrawal', () => void Linking.openURL(sitePageUrl('/withdrawal'))) : null}
          {europe ? row(tr('legalNotice'), Scale, '/legal/legal-notice', () => router.push('/legal/legal-notice')) : null}
        </ListGroup>

        <ListGroup title={common('theme.label')}>
          <ThemePicker key="theme" />
        </ListGroup>

        {user ? (
          <ListGroup>
            <ListRow key="logout" title={tr('signOut')} icon={LogOut} destructive chevron={false} onPress={() => go(() => void handleLogout())} />
          </ListGroup>
        ) : null}
      </View>

      <View style={{ height: insets.bottom }} />
    </ModalSheet>
  )
}

// One menu sheet for the whole app, mounted at the root; every header's MenuButton opens it.
const useMenuStore = create<{ open: boolean; setOpen: (open: boolean) => void }>(set => ({ open: false, setOpen: open => set({ open }) }))
export const openMenu = () => useMenuStore.getState().setOpen(true)
const closeMenu = () => useMenuStore.getState().setOpen(false)

export function MenuSheetHost() {
  const open = useMenuStore(s => s.open)
  return <MenuSheet open={open} onClose={closeMenu} />
}
