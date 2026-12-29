// A client navigation that has begun: LocaleLink announces it, NavigationProgress shows it until the page lands.
export const NAVIGATION_START = 'jeffi:navigation-start'

export function announceNavigation(href: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(NAVIGATION_START, { detail: href }))
}
