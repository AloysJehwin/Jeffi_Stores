// When to turn the app's layout. Pure, so the tests can check it without a phone.
export type Dir = 'ltr' | 'rtl'

/** none: leave it; set: write the native flags for the next start; reload: write them and reload now. */
export type Turn = { action: 'none' | 'set' | 'reload'; clearTried: boolean }

/**
 * wanted: the app language's direction; current: I18nManager.isRTL of this run (fixed until a reload);
 * tried: the direction a reload was last made for (kept on the phone); mayReload: only the language screen, after
 * the choice is saved. A reload is tried once per wanted direction, so a phone that refuses never loops.
 */
export function turnFor(wanted: Dir, current: Dir, tried: string | null, mayReload: boolean): Turn {
  const clearTried = tried != null && (tried !== wanted || wanted === current)
  if (wanted === current || tried === wanted) return { action: 'none', clearTried }
  return { action: mayReload ? 'reload' : 'set', clearTried }
}

/** The native calls for a direction: right to left forces it; left to right also stops a right-to-left phone
 *  (Android's allowRTL) from mirroring an app read in English. */
export const flagsFor = (dir: Dir) => ({ allowRTL: dir === 'rtl', forceRTL: dir === 'rtl' })
