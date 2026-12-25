// The page header's "Customise dashboard" (a "…" row on phones) opens the settings DashboardClient holds.

const subs = new Set<() => void>()

export const openDashboardSettings = () => subs.forEach(f => f())

export function onDashboardSettings(f: () => void) {
  subs.add(f)
  return () => void subs.delete(f)
}
