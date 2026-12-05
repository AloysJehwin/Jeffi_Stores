import { BadgePercent, Bell, Package, ShieldCheck, TrendingDown } from 'lucide-react-native'
import type { NotificationCategory } from '../../api/notifications'
import { getTranslations } from '../../i18n'
import type { IconComponent } from '../../ui'

// Labels are the Android channel names in lib/push.ts. Getters, so both follow the app's language.
// i18n-keys: mobile.push.channels.*, mobile.pushPrompt.categories.*
const meta = (c: NotificationCategory, icon: IconComponent) => ({
  icon,
  get label() {
    return getTranslations('mobile.push.channels')(`${c}.name`)
  },
  get description() {
    return getTranslations('mobile.pushPrompt.categories')(c)
  },
})

export const CATEGORY_META: Record<NotificationCategory, { label: string; description: string; icon: IconComponent }> = {
  orders: meta('orders', Package),
  account: meta('account', ShieldCheck),
  offers: meta('offers', BadgePercent),
  price_alerts: meta('price_alerts', TrendingDown),
}

export const categoryIcon = (c: string | null | undefined): IconComponent =>
  (c && c in CATEGORY_META ? CATEGORY_META[c as NotificationCategory].icon : Bell)
