// The shopper's recently viewed products as RecentlyViewed keeps them in the browser, newest first.
export const RECENT_KEY = 'jeffi_recently_viewed'
export const MAX_RECENT_IDS = 7

/** The ids on the browser's recently viewed list; none on the server or when storage can't be read. */
export function readRecentIds(max = MAX_RECENT_IDS): string[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const list: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(list) ? list.map(p => (p as { id?: unknown })?.id).filter((id): id is string => typeof id === 'string').slice(0, max) : []
  } catch {
    return []
  }
}
