// No 'use client': PageHeader (server) and DetailHeader (client) share these.
// Phones (infra/docs/MOBILE_UI.md): the back link on a line of its own, then one line of icon, title and at most two
// buttons of the control height (the main action and "…"), all centred on the title's first line (2px + a 28px line = the
// middle of a 32px button).

export const headerRow = 'flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5'

export const headerBack = 'flex min-h-8 min-w-0 basis-full items-center self-center'

/** Takes the room the actions leave, so a long description wraps beside them; they go below it only when it is left less than 14rem. */
export const headerTitle = (_back?: boolean) => 'flex min-w-0 flex-1 items-start gap-3 md:basis-56 md:items-center'

/** What the page shows, beside the actions; on phones a line of its own below the title. */
export const headerChoice = 'min-w-0 max-w-full shrink-0 max-md:order-last max-md:basis-full'

/** The block beside the icon: on phones at least the control height, its first line level with the buttons. */
export const headerText = 'min-w-0 flex-1 max-md:min-h-control max-md:py-0.5'

export const headerH1 = 'min-w-0 break-words text-2xl font-bold text-foreground max-md:line-clamp-2 max-md:text-xl max-md:leading-7'

/** The leading icon, logo or avatar: as given from md up; on phones a 28px box (a 24px glyph, initials at 12px) on the title's first line. */
export const headerMedia =
  'contents max-md:mt-0.5 max-md:grid max-md:size-7 max-md:shrink-0 max-md:place-items-center max-md:overflow-hidden max-md:rounded-lg max-md:empty:hidden max-md:[&>svg]:!size-6 max-md:[&>:not(svg)]:!size-7 max-md:[&>:not(svg)]:!rounded-lg max-md:[&>:not(svg)]:!text-xs'

/** The action row with the page's states on the line below it, both at the end side. On phones the two are lines of the
 * header itself: the buttons beside the title, the states across the page under it. */
export const headerSide = 'ms-auto flex max-w-full shrink-0 flex-col items-end gap-1.5 max-md:contents'

export const headerStates = 'flex max-w-full flex-wrap items-center justify-end gap-1.5 max-md:basis-full'

export const headerActions = (_back?: boolean) =>
  'ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 max-md:flex-nowrap max-md:gap-1.5'
