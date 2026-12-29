// label: A compact bar with the logo and the name bold at the start and the main action as a small solid button, the sections on a dark strip under it; on a phone a dark menu button beside the action opens them as a list
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="relative bg-surface text-secondary-900">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-2.5">
                  {b.logo && (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-secondary-900/15 bg-white p-1">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="40px" priority className="h-full w-full" />
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-lg font-extrabold leading-tight sm:text-xl">{b.name}</span>
                </Link>
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    aria-label={w.reach.label}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md bg-primary-700 px-3 text-sm font-bold text-white transition-colors hover:bg-primary-800 sm:px-4"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    <span className="hidden sm:inline">{w.reach.label}</span>
                  </Link>
                  <span aria-hidden="true" className="h-11 w-11 md:hidden" />
                </div>
              </div>
              <details className="group md:hidden">
                <summary aria-label={w.label.sections} className="absolute end-4 top-2.5 flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-md bg-secondary-900 text-white transition-colors group-open:bg-primary-700 sm:end-6 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="flex w-5 flex-col gap-1">
                    <span className="h-0.5 rounded-full bg-current transition group-open:translate-y-1.5 group-open:rotate-45" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:opacity-0" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:-translate-y-1.5 group-open:-rotate-45" />
                  </span>
                </summary>
                <nav aria-label={w.label.sections} className="bg-secondary-900 text-white">
                  <div className="flex flex-col px-2 py-1 sm:px-4">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="flex min-h-12 items-center border-b border-white/10 px-3 text-base font-semibold transition-colors last:border-b-0 hover:bg-white/10">
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </details>
              <nav aria-label={w.label.sections} className="hidden bg-secondary-900 text-white md:block">
                <div className="mx-auto max-w-6xl overflow-x-auto px-2 [scrollbar-width:none] sm:px-4">
                  <div className="flex w-max">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-3 text-sm font-semibold transition-colors hover:bg-white/10">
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
