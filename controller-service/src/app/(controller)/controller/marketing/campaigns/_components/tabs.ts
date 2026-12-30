// Server-safe: the page reads ?tab against this list.
export const HOME_TABS = ['campaigns', 'scenarios', 'data', 'segments', 'unsubscribes'] as const
export type HomeTab = (typeof HOME_TABS)[number]
