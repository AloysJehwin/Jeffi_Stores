import { useTranslations } from 'use-intl'
import { packNote, type SoldPack } from '../../../../../infra/shared/api-contracts/src/sold-as'
import { unitSymbol } from '../../../../../infra/shared/api-contracts/src/unit-symbol'
import { Text } from '../../ui'
import { num } from '../../lib/format'

/** Under a pack's price, in small: "1 box = 10 pc · Min: 5" (the web's PackNote). */
export default function PackNote({ pack, className = '' }: { pack?: SoldPack | null; className?: string }) {
  const tr = useTranslations('mobile.product.quantity')
  if (!pack) return null
  return <Text className={`text-[11px] leading-tight text-foreground-muted ${className}`}>{packNote(pack, unitSymbol, num, value => tr('min', { value }))}</Text>
}
