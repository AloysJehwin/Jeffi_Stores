// label: A light header: the logo in a soft circle and the name, the main action as a small rounded button, the sections as a quiet row of soft links; on a phone a round menu button beside the action opens them as a list
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="relative border-b border-primary-100 bg-surface text-secondary-900">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3">
                  {b.logo && (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-50 p-1.5">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="44px" priority className="h-full w-full" />
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-lg font-semibold leading-tight sm:text-xl">{b.name}</span>
                </Link>
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    aria-label={w.reach.label}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary-700 px-3 text-sm font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800 sm:px-5"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    <span className="hidden sm:inline">{w.reach.label}</span>
                  </Link>
                  <span aria-hidden="true" className="h-11 w-11 md:hidden" />
                </div>
              </div>
              <details className="group md:hidden">
                <summary aria-label={w.label.sections} className="absolute end-5 top-3 flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full bg-primary-50 text-secondary-900 transition-colors group-open:bg-primary-100 sm:end-8 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="flex w-5 flex-col gap-1">
                    <span className="h-0.5 rounded-full bg-current transition group-open:translate-y-1.5 group-open:rotate-45" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:opacity-0" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:-translate-y-1.5 group-open:-rotate-45" />
                  </span>
                </summary>
                <nav aria-label={w.label.sections} className="border-t border-primary-100 px-3 py-2 sm:px-6">
                  <div className="flex flex-col">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="flex min-h-12 items-center rounded-2xl px-4 text-base font-medium text-secondary-900 transition-colors hover:bg-primary-50 hover:text-primary-700">
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </details>
              <nav aria-label={w.label.sections} className="hidden md:block">
                <div className="mx-auto max-w-6xl overflow-x-auto px-3 pb-2 [scrollbar-width:none] sm:px-6">
                  <div className="mx-auto flex w-max gap-1">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-medium text-secondary-900/90 transition-colors hover:bg-primary-50 hover:text-primary-700">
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
