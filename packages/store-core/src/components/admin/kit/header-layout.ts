// No 'use client': PageHeader (server) and DetailHeader (client) share these.
// Below md, a header with a back link puts its actions on the back link's row (the link truncates) and gives the title
// the full width under them; without one the actions sit beside the title, capped so the title keeps room.

export const headerRow = 'flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5'

export const headerBack = 'flex min-h-8 min-w-0 items-center self-center max-md:flex-1 md:basis-full'

export const headerTitle = (back: boolean) =>
  `flex min-w-0 items-start gap-3 md:items-center ${back ? 'max-md:order-last max-md:basis-full' : 'max-md:flex-1'}`

export const headerH1 = 'min-w-0 break-words text-2xl font-bold text-foreground max-md:text-xl'

export const headerActions = (back: boolean) =>
  `ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 empty:hidden max-md:gap-1.5 ${back ? 'max-md:max-w-[80%]' : 'max-md:max-w-[60%]'}`
