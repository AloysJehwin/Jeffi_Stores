// Shared by the feed's rows and their skeletons, so a skeleton is the size of the row that replaces it.

/** Rows alternate backgrounds. */
export const FEED_SECTION = ['py-6 md:py-10 bg-surface', 'py-6 md:py-10 bg-surface-secondary']
/** The owner's own heading above the whole feed. */
export const FEED_INTRO = 'container mx-auto px-4 pt-8 md:pt-12 pb-2 text-center'
export const FEED_INTRO_TITLE = 'text-2xl md:text-3xl font-black text-foreground tracking-tight break-words'
export const FEED_HEAD = 'flex items-end justify-between gap-3 mb-4 md:mb-5'
export const FEED_EYEBROW = 'h-4 mb-1 text-primary-500 text-[10px] leading-4 font-black uppercase tracking-[0.2em] truncate'
/** The heading adds `ui-heading` where it is written, for the theme check. */
export const FEED_TITLE = 'h-7 md:h-8 text-xl md:text-2xl leading-7 md:leading-8 font-black text-foreground tracking-tight truncate'
export const FEED_VIEW_ALL = 'flex items-center gap-1 min-h-11 -my-2 text-sm text-accent-500 hover:text-accent-400 font-semibold shrink-0 whitespace-nowrap transition-colors'
/** Two cards and the next one peeking on phones. */
export const FEED_CARD_ITEM = 'w-[45%] sm:w-[30%] lg:w-[18%]'
export const FEED_TILE_ITEM = 'w-[30%] sm:w-[18%] lg:w-[11%]'
// Cut at the sides only, so the cards keep their shadows.
export const FEED_RAIL = '-mx-2 px-2 flex gap-3 md:gap-5 overflow-x-clip'
export const FEED_TILE = 'ui-card group flex flex-col items-center gap-2 p-3 rounded-xl bg-surface-elevated border border-border-default hover:border-primary-400/60 transition-colors'
export const FEED_TILE_MEDIA = 'w-14 h-14 shrink-0 overflow-hidden flex items-center justify-center bg-surface-secondary border border-border-default'
export const FEED_TILE_NAME = 'h-8 w-full text-xs leading-4 font-semibold text-center text-foreground line-clamp-2 group-hover:text-primary-600 transition-colors'
export const FEED_TILE_COUNT = 'h-4 text-[10px] leading-4 text-foreground-muted'
