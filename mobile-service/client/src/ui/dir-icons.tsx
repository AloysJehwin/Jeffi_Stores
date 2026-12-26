import { forwardRef } from 'react'
import { I18nManager } from 'react-native'
import * as Lucide from 'lucide-react-native'
import type { LucideIcon, LucideProps } from 'lucide-react-native'

// Arrows that mean forward and back, imported from here instead of lucide. Left to right
// they are lucide's own components; right to left they are drawn mirrored. A caller's transform replaces the mirror.
const MIRROR = { transform: [{ scaleX: -1 }] }

function turned(Icon: LucideIcon): LucideIcon {
  if (!I18nManager.isRTL) return Icon
  const T = forwardRef<unknown, LucideProps>((props, ref) => {
    // The icon takes a ref; its props type doesn't name it.
    const all = { ref, ...props, style: [MIRROR, props.style] } as LucideProps
    return <Icon {...all} />
  })
  T.displayName = `Turned${Icon.displayName ?? ''}`
  return T as unknown as LucideIcon
}

export const ChevronLeft = turned(Lucide.ChevronLeft)
export const ChevronRight = turned(Lucide.ChevronRight)
export const ArrowLeft = turned(Lucide.ArrowLeft)
export const ArrowRight = turned(Lucide.ArrowRight)
export const Send = turned(Lucide.Send)
export const SendHorizontal = turned(Lucide.SendHorizontal)
export const LogIn = turned(Lucide.LogIn)
export const LogOut = turned(Lucide.LogOut)
export const Undo2 = turned(Lucide.Undo2)
