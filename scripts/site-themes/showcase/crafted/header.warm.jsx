// label: The name in the serif beside a small round logo, the main action as a rounded button, the sections in a quiet italic row between stitched lines; on a phone a stitched line under the bar and a menu button beside the action that opens them as a list
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="relative bg-surface text-secondary-900">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 border-b border-dashed border-primary-700/40 px-5 py-3 sm:px-8 sm:py-4 md:border-b-0">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3">
                  {b.logo && (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-50 p-1.5 ring-1 ring-primary-700/20">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="44px" priority className="h-full w-full" />
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-xl font-semibold leading-tight sm:text-2xl">{b.name}</span>
                </Link>
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    aria-label={w.reach.label}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg border-2 border-primary-700 px-3 text-sm font-semibold text-primary-700 transition-colors hover:bg-primary-700 hover:text-white sm:px-4"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    <span className="hidden sm:inline">{w.reach.label}</span>
                  </Link>
                  <span aria-hidden="true" className="h-11 w-11 md:hidden" />
                </div>
              </div>
              <details className="group md:hidden">
                <summary aria-label={w.label.sections} className="absolute end-5 top-3 flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-lg border border-dashed border-primary-700/50 text-secondary-900 transition-colors group-open:bg-primary-50 sm:end-8 sm:top-4 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="flex w-5 flex-col gap-1">
                    <span className="h-0.5 rounded-full bg-current transition group-open:translate-y-1.5 group-open:rotate-45" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:opacity-0" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:-translate-y-1.5 group-open:-rotate-45" />
                  </span>
                </summary>
                <nav aria-label={w.label.sections} className="border-b border-dashed border-primary-700/40 px-5 py-1 sm:px-8">
                  <div className="flex flex-col">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="flex min-h-12 items-center border-b border-dashed border-primary-700/20 font-display text-lg italic transition-colors last:border-b-0 hover:text-primary-700">
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </details>
              <nav aria-label={w.label.sections} className="hidden border-y border-dashed border-primary-700/40 md:block">
                <div className="mx-auto max-w-6xl overflow-x-auto px-3 [scrollbar-width:none] sm:px-6">
                  <div className="mx-auto flex w-max">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-3 font-display text-base italic transition-colors hover:text-primary-700">
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </div>
              </nav>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
