// label: The name set like a masthead between thin rules, the sections as a running line under a double rule; on a phone a square menu button beside the action opens them as a ruled list
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="bg-surface text-secondary-900">
              <div className="relative mx-auto max-w-7xl px-5 pt-3 sm:px-8 sm:pt-5">
                <div className="flex min-h-16 items-center justify-between gap-4 border-y border-secondary-900 py-2 lg:grid lg:min-h-32 lg:grid-cols-[1fr_auto_1fr] lg:gap-8 lg:py-4">
                  <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3 lg:col-start-2 lg:justify-center">
                    {b.logo && <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="56px" priority className="h-10 w-10 shrink-0 lg:h-14 lg:w-14" />}
                    <span className="line-clamp-2 break-words font-display text-2xl font-bold leading-[1.1] tracking-tight sm:text-3xl lg:text-center lg:text-6xl text-balance">{b.name}</span>
                  </Link>
                  <div className="flex shrink-0 items-center gap-2 lg:col-start-3 lg:justify-self-end">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      aria-label={w.reach.label}
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 border border-secondary-900 px-3 text-sm font-semibold transition-colors hover:bg-secondary-900 hover:text-white sm:px-4"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      <span className="hidden sm:inline">{w.reach.label}</span>
                    </Link>
                    <span aria-hidden="true" className="h-11 w-11 md:hidden" />
                  </div>
                </div>
                <details className="group md:hidden">
                  <summary aria-label={w.label.sections} className="absolute end-5 top-6 flex h-11 w-11 cursor-pointer list-none items-center justify-center border border-secondary-900 transition-colors group-open:bg-secondary-900 group-open:text-white sm:end-8 sm:top-8 [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="flex w-5 flex-col gap-1">
                      <span className="h-0.5 rounded-full bg-current transition group-open:translate-y-1.5 group-open:rotate-45" />
                      <span className="h-0.5 rounded-full bg-current transition group-open:opacity-0" />
                      <span className="h-0.5 rounded-full bg-current transition group-open:-translate-y-1.5 group-open:-rotate-45" />
                    </span>
                  </summary>
                  <nav aria-label={w.label.sections} className="mt-[3px] border-y border-secondary-900">
                    <div className="flex flex-col">
                      {w.nav.map((n, i) => (
                        <Link key={i} href={n.href} className="flex min-h-12 items-center border-t border-border-default text-sm font-semibold uppercase tracking-[0.18em] transition-colors first:border-t-0 hover:text-primary-700">
                          {n.label}
                        </Link>
                      ))}
                    </div>
                  </nav>
                </details>
                <nav aria-label={w.label.sections} className="mt-[3px] hidden border-y border-secondary-900 md:block">
                  <div className="-mx-5 flex overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:justify-center">
                    {w.nav.map((n, i) => (
                      <Link
                        key={i}
                        href={n.href}
                        className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-s border-border-default px-4 text-xs font-semibold uppercase tracking-[0.18em] transition-colors first:border-s-0 first:ps-0 hover:text-primary-700 lg:px-6 lg:first:ps-6"
                      >
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </div>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
