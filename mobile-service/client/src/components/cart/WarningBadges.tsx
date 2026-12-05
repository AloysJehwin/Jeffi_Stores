import { View } from 'react-native'
import { Badge, type IconComponent, type Tone } from '../../ui'
import { Diamond, Flame, TriangleAlert } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { status } from '../../theme'

// Mirror of controller-service components/shared/ProductWarningBadges.tsx.
const filled = (Icon: IconComponent): IconComponent =>
  function Filled(p) {
    return <Icon {...p} fill={status.white} />
  }

// i18n-keys: mobile.cart.warnings.*
const BADGES: { key: 'flammable' | 'hazardous' | 'fragile'; icon: IconComponent; tone: Tone }[] = [
  { key: 'flammable', icon: filled(Flame), tone: 'danger' },
  { key: 'hazardous', icon: filled(TriangleAlert), tone: 'progress' },
  { key: 'fragile', icon: filled(Diamond), tone: 'info' },
]

export default function WarningBadges({
  fragile,
  hazardous,
  flammable,
  size = 'sm',
}: {
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
  size?: 'sm' | 'xs'
}) {
  const tr = useTranslations('mobile.cart')
  const on = { flammable: !!flammable, hazardous: !!hazardous, fragile: !!fragile }
  const shown = BADGES.filter(b => on[b.key])
  if (shown.length === 0) return null
  return (
    <View className="flex-row flex-wrap gap-1">
      {shown.map(b => (
        <Badge key={b.key} label={tr(`warnings.${b.key}`)} tone={b.tone} icon={b.icon} solid size={size === 'xs' ? 'sm' : 'md'} />
      ))}
    </View>
  )
}
