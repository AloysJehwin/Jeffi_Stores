/** One-click scope bundles for common staff roles; the team forms apply them to the scope grid. */
export const STAFF_PRESETS = [
  { id: 'packer', scopes: ['packing:read', 'packing:write', 'orders:read', 'packing_slips:read', 'quick_scan:read'] },
] as const

export type StaffPreset = (typeof STAFF_PRESETS)[number]

/** The preset's scopes the plan allows (all of them when no allow-list is given). */
export function presetScopes(preset: { scopes: readonly string[] }, allowedKeys?: string[]): string[] {
  return preset.scopes.filter(k => !allowedKeys || allowedKeys.includes(k))
}
