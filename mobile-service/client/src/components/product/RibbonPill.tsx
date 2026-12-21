import { View } from 'react-native'
import { TONES, Text, cn, type Tone } from '../../ui'
import type { Ribbon, RibbonTone } from '../../lib/ribbon'

const TONE: Record<RibbonTone, Tone> = { sale: 'danger', accent: 'accent', primary: 'brand', dark: 'neutral', success: 'success' }

/** The owner's ribbon on a product photo, in their words (not uppercased, unlike Pill). */
export default function RibbonPill({ ribbon, className }: { ribbon: Ribbon; className?: string }) {
  return (
    <View className={cn('max-w-full self-start rounded-lg px-2 py-1', TONES[TONE[ribbon.tone] ?? 'danger'].solid, className)}>
      <Text numberOfLines={1} className="text-[11px] font-extrabold text-white">
        {ribbon.text}
      </Text>
    </View>
  )
}
