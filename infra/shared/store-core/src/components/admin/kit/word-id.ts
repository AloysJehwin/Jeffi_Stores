/** Where a kit word that visitor apps also draw is loaded: admin.kit in the consoles, ui.sharedKit elsewhere. */
// i18n-keys: ui.sharedKit.*
export function kitWordId(all: { has: (id: string) => boolean }, key: string): string | undefined {
  return [`admin.kit.${key}`, `ui.sharedKit.${key}`].find(id => all.has(id))
}
