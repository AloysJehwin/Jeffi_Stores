export const PAGE_SIZE = 20

/** 1 … 4 5 [6] 7 8 … 20 */
export function pageWindow(page: number, pages: number): Array<number | '…'> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const out: Array<number | '…'> = [1]
  const from = Math.max(2, page - 1), to = Math.min(pages - 1, page + 1)
  if (from > 2) out.push('…')
  for (let i = from; i <= to; i++) out.push(i)
  if (to < pages - 1) out.push('…')
  out.push(pages)
  return out
}

export const pageParam = (v: string | string[] | undefined, pages: number) =>
  Math.min(Math.max(1, parseInt(String(v ?? '1'), 10) || 1), Math.max(1, pages))

const BTN = 'ecom-focus inline-flex h-9 min-w-9 max-sm:h-11 max-sm:min-w-11 max-md:h-control max-md:min-w-control items-center justify-center rounded-full px-3 text-sm font-semibold transition-all duration-200 hover:-translate-y-px active:scale-95 motion-reduce:transform-none motion-reduce:transition-none'
export const PAGE_CLS = {
  base: BTN,
  wrap: 'flex flex-wrap items-center justify-between gap-3 pt-4',
  info: 'text-xs text-foreground-muted tabular-nums',
  btn: `${BTN} org-sand org-sand-hover text-foreground`,
  active: `${BTN} ecom-sel`,
  disabled: `${BTN} org-sand opacity-40 pointer-events-none`,
}
