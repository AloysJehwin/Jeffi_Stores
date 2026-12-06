import { Tabs } from 'expo-router'
import { useTranslations } from 'use-intl'
import { useTokens } from '../../src/theme'

// No bottom bar: the top bar carries search, the cart and the menu. The tab navigator stays so
// these screens keep their routes and state.
export default function TabLayout() {
  const t = useTokens()
  const tr = useTranslations('mobile.nav')
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarStyle: { display: 'none' }, sceneStyle: { backgroundColor: t.surface } }}>
      <Tabs.Screen name="index" options={{ title: tr('tabs.home') }} />
      <Tabs.Screen name="products" options={{ title: tr('tabs.products') }} />
      <Tabs.Screen name="cart" options={{ title: tr('tabs.cart') }} />
      <Tabs.Screen name="wishlist" options={{ title: tr('tabs.wishlist') }} />
      <Tabs.Screen name="account" options={{ title: tr('tabs.account') }} />
    </Tabs>
  )
}
