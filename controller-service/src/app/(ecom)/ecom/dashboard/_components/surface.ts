// The portal's surface shapes (infra/docs/ECOM_PORTAL_SHAPES.md). A plain module, so server components and loading states
// can use them too.

/** A card: the one framed surface of a page. */
export const cardCls = 'rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-6 max-md:p-4'

/** A tile holding one figure. */
export const tileCls = 'min-w-0 rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4'

/** A group inside a card: a tint, no second frame. */
export const wellCls = 'rounded-xl bg-surface-secondary p-4'

/** A card or section title. */
export const cardTitleCls = 'min-w-0 break-words text-base font-semibold text-foreground'

/** A label over a figure or a column, in sentence case: small capitals pull Indian scripts apart. */
export const labelCls = 'text-xs font-medium text-foreground-muted'
