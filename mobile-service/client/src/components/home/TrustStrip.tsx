import { View } from 'react-native'
import { Text } from '../../ui'
import {
  Award, BadgeCheck, Banknote, Boxes, Clock, CreditCard, Factory, FileText, Globe, Headphones, Heart, Lock,
  MapPin, MessageCircle, Package, PackageCheck, Percent, Phone, Receipt, Rocket, RotateCcw, ShieldCheck, Star,
  Tag, ThumbsUp, TrendingDown, Truck, Users, Wallet, Warehouse, Wrench, Zap, type LucideIcon,
} from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { accent } from '../../theme'
import { money } from '../../lib/format'
import { indianPromise } from '../../lib/indianTiles'
import { useStoreIsIndia } from '../../stores/regionStore'
import type { SectionProps } from '../../types/home'

// Mirror of controller-service components/visitor/home/TrustStrip.tsx at the mobile breakpoint.

// The admin icon picker's options (editors/icon-options.ts); IconByName falls back to Package.
const ICONS: Record<string, LucideIcon> = {
  Award, BadgeCheck, Banknote, Boxes, Clock, CreditCard, Factory, FileText, Globe, Headphones, Heart, Lock,
  MapPin, MessageCircle, Package, PackageCheck, Percent, Phone, Receipt, Rocket, RotateCcw, ShieldCheck, Star,
  Tag, ThumbsUp, TrendingDown, Truck, Users, Wallet, Warehouse, Wrench, Zap,
}

export default function TrustStrip({ section, data }: SectionProps) {
  const tr = useTranslations('mobile.home.trust')
  const isIndia = useStoreIsIndia()
  const amount = money(data.freeShippingThreshold, 'loose')
  const defaults = [
    { icon: 'Truck', label: tr('freeDelivery', { amount }) },
    { icon: 'Receipt', label: tr('gstInvoice') },
    { icon: 'Boxes', label: tr('inStock') },
    { icon: 'CreditCard', label: tr('cod') },
  ]
  const saved = section.items && section.items.length > 0 ? section.items : null
  // Abroad: no GST invoice, cash on delivery or UPI (Indian promises), and no free-delivery tile without a threshold.
  const free = data.freeShippingThreshold > 0
  const source: { icon: string; label?: string }[] = isIndia
    ? (saved ?? defaults)
    : saved
      ? saved.filter(item => !indianPromise(item.label) && (free || !(item.label ?? '').includes('{amount}')))
      : [...(free ? [defaults[0]] : []), defaults[2]]
  // Store-written tiles may carry {amount} themselves.
  const tiles = source.map(item => ({
    icon: item.icon,
    label: (item.label ?? '').replace(/\{amount\}/g, amount),
  }))
  if (!tiles.length) return null

  return (
    <View className="border-b border-border-default bg-surface-elevated px-4">
      <View className="flex-row flex-wrap">
        {tiles.map((item, i) => {
          const Icon = ICONS[item.icon] ?? Package
          return (
            // divide-y: every tile after the first gets a top border
            <View
              key={i}
              className={`flex-row items-center gap-2 px-3 py-3 ${i > 0 ? 'border-t border-border-default' : ''}`}
              style={{ width: '50%' }}
            >
              <Icon size={20} color={accent[500]} />
              <Text className="shrink text-xs font-semibold leading-tight text-foreground-secondary">{item.label}</Text>
            </View>
          )
        })}
      </View>
    </View>
  )
}
