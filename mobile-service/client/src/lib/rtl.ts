// Right-to-left decisions, pure so the tests can check them without a phone. In RN 0.88 (Fabric) a right-to-left
// layout already swaps left and right in margins, padding, positions, borders, corner radii and textAlign
// (YogaLayoutableShadowNode::swapStyleLeftAndRight, doLeftAndRightSwapInRTL defaults to true on both systems).
// What it leaves physical is handled here: gradients, transforms, scroll offsets, finger moves and arrows.

/** A sideways gradient follows the text it sits behind; downward and diagonal ones stay. */
export function mirrorGradient<D extends string>(dir: D, rtl: boolean): D {
  if (!rtl) return dir
  return (dir === 'l' ? 'r' : dir === 'r' ? 'l' : dir) as D
}

/**
 * A horizontal scroller's offset counted from its first item, or back. In a right-to-left layout RN 0.88 starts the
 * scroller at its right end on both systems (Android: ReactHorizontalScrollView adjustPositionForContentChangeRTL;
 * iOS: the scroll view is mirrored by a transform), but contentOffset.x and scrollTo({ x }) still count from the left
 * edge, as VirtualizedList assumes (_offsetFromScrollEvent). `max` is content width minus viewport width.
 */
export const mirrorOffset = (x: number, max: number, rtl: boolean) => (rtl ? Math.max(0, max - x) : x)

/** A finger's sideways move: 1 for the next item, -1 for the previous. Left to right a swipe left is next. */
export const swipeStep = (dx: number, rtl: boolean): 1 | -1 => ((dx < 0) !== rtl ? 1 : -1)

/** A sideways transform that means "towards the end" (a parallax drift, a switch's knob) turns in a right-to-left layout. */
export function towardsEnd(tx: number, rtl: boolean) {
  'worklet' // runs inside animated styles too
  return rtl ? -tx : tx
}

/** A tap on a story: -1 (previous) in the `zone` share of the width where the line starts, else 1. `x` is from the left. */
export function tapStep(x: number, width: number, zone: number, rtl: boolean): 1 | -1 {
  'worklet'
  return (rtl ? width - x : x) < width * zone ? -1 : 1
}

const LRI = '\u2066'
const PDI = '\u2069'

/** A value that reads left to right (an amount, order number, phone, code, email or web address) kept whole inside
 *  right-to-left text: a Unicode left-to-right isolate. Text in a left-to-right language is returned as it is. */
export function isolateLtr(value: string | number | null | undefined, rtl: boolean): string {
  const s = value == null ? '' : String(value)
  return rtl && s !== '' && !s.startsWith(LRI) ? `${LRI}${s}${PDI}` : s
}

/** Fields that are typed left to right whatever the language: numbers, phones, email and web addresses. */
const LTR_KEYBOARDS = new Set(['number-pad', 'decimal-pad', 'numeric', 'phone-pad', 'email-address', 'url', 'numbers-and-punctuation', 'ascii-capable-number-pad'])
export const typesLtr = (keyboardType: string | undefined) => !!keyboardType && LTR_KEYBOARDS.has(keyboardType)

/** Scripts whose letters join: letter spacing pulls them apart and they have no italics. */
const JOINED = new Set(['ar', 'fa', 'ur', 'ps', 'sd'])
export const joinsLetters = (locale: string) => JOINED.has(locale.split('-')[0])

/** A language's own name in a list of names: kept in its own direction (an isolate) when that differs from the
 *  layout's, so the row still lines up with the others. Names that read the layout's way are returned as they are. */
export function ownDirection(name: string, dir: 'ltr' | 'rtl', layoutRtl: boolean): string {
  if ((dir === 'rtl') === layoutRtl) return name
  return `${dir === 'rtl' ? '\u2067' : LRI}${name}${PDI}`
}
