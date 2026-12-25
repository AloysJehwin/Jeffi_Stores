// Right-to-left decisions, pure so the tests can check them without a phone. In RN 0.88 (Fabric) a right-to-left
// layout already swaps left and right in margins, padding, positions, borders, corner radii and textAlign
// (YogaLayoutableShadowNode::swapStyleLeftAndRight, doLeftAndRightSwapInRTL defaults to true on both systems).
// What it leaves physical is handled here: gradients, transforms, scroll offsets, finger moves and arrows.

/** A sideways gradient follows the text it sits behind; downward and diagonal ones stay. */
export function mirrorGradient<D extends string>(dir: D, rtl: boolean): D {
  if (!rtl) return dir
  return (dir === 'l' ? 'r' : dir === 'r' ? 'l' : dir) as D
}
