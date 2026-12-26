// Looks of the services / warranty picker, shared by the live picker and the Site Builder preview.
// The ui-* hooks let a theme restyle it like the variant buttons and cards around it.

export type AddonLayout = 'cards' | 'chips' | 'list'
export type AddonShow = 'all' | 'service' | 'warranty'

export const addonCardCls = (on: boolean) =>
  `ui-card flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
    on ? 'border-accent-500 bg-surface-secondary' : 'border-border-default bg-surface-elevated hover:border-accent-400'
  }`

export const addonChipCls = (on: boolean) =>
  `ui-btn inline-flex min-h-11 max-md:min-h-control items-center gap-2 rounded-full border px-4 py-2 max-md:py-1.5 text-sm font-medium transition-colors ${
    on ? 'bg-accent-500 text-white border-accent-500' : 'bg-surface-elevated text-foreground-secondary border-border-secondary hover:border-accent-400'
  }`

export const ADDON_ROW_CLS = 'flex items-start gap-3 py-2.5 cursor-pointer'
export const ADDON_LIST_CLS = 'divide-y divide-border-default border-y border-border-default'
export const ADDON_LEGEND_CLS = 'mb-2 text-sm font-medium text-foreground'
export const ADDON_CHECK_CLS = 'mt-0.5 h-4 w-4 shrink-0 accent-accent-500'
export const ADDON_PRICE_CLS = 'shrink-0 whitespace-nowrap text-sm font-semibold text-foreground'
export const ADDON_NOTE_CLS = 'text-xs font-normal text-foreground-muted'
