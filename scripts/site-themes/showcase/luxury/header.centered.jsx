// label: The name centred in wide-spaced capitals on a dark band, the sections as a quiet line under a thin rule, the main way to reach them small at its end; on a phone the line holds a menu that opens the sections as a quiet list
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="bg-secondary-900 text-white">
              <div className="mx-auto max-w-7xl px-5 sm:px-8">
                <div className="flex justify-center py-6 sm:py-8 lg:py-10">
                  <Link href="#top" className="inline-flex min-h-11 max-w-full items-center justify-center gap-3 lg:flex-col lg:gap-4">
                    {b.logo && <Image src={b.logo} alt="" aspect="1:1" fit="contain" sizes="56px" priority className="h-10 w-10 shrink-0 lg:h-14 lg:w-14" />}
                    <span className="min-w-0 break-words text-center font-display text-xl font-normal uppercase leading-snug tracking-[0.28em] sm:text-2xl lg:text-3xl text-balance">{b.name}</span>
                  </Link>
                </div>
                <div className="flex items-start gap-3 border-t border-primary-300/40 md:items-center lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-8">
                  <details className="group min-w-0 flex-1 md:hidden">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 text-xs font-medium uppercase tracking-[0.24em] text-white/90 [&::-webkit-details-marker]:hidden">
                      <span aria-hidden="true" className="flex w-5 flex-col gap-1">
                        <span className="h-0.5 rounded-full bg-current transition group-open:translate-y-1.5 group-open:rotate-45" />
                        <span className="h-0.5 rounded-full bg-current transition group-open:opacity-0" />
                        <span className="h-0.5 rounded-full bg-current transition group-open:-translate-y-1.5 group-open:-rotate-45" />
                      </span>
                      <span>{w.label.sections}</span>
                    </summary>
                    <nav aria-label={w.label.sections} className="pb-4">
                      <div className="flex flex-col">
                        {w.nav.map((n, i) => (
                          <Link key={i} href={n.href} className="flex min-h-12 items-center text-sm font-medium uppercase tracking-[0.24em] text-white/90 transition-colors hover:text-primary-300">
                            {n.label}
                          </Link>
                        ))}
                      </div>
                    </nav>
                  </details>
                  <nav aria-label={w.label.sections} className="hidden min-w-0 flex-1 md:block lg:col-start-2">
                    <div className="-ms-5 overflow-x-auto ps-5 [scrollbar-width:none] sm:ms-0 sm:ps-0">
                      <div className="flex w-max lg:mx-auto">
                        {w.nav.map((n, i) => (
                          <Link
                            key={i}
                            href={n.href}
                            className="inline-flex min-h-12 shrink-0 items-center whitespace-nowrap px-3 text-xs font-medium uppercase tracking-[0.24em] text-white/90 transition-colors first:ps-0 hover:text-primary-300 lg:px-5 lg:first:ps-5"
                          >
                            {n.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  </nav>
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    aria-label={w.reach.label}
                    className="mt-0.5 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 border border-primary-300 px-3 text-xs font-medium uppercase tracking-[0.24em] text-primary-300 transition-colors hover:bg-primary-300 hover:text-secondary-900 sm:px-5 md:mt-0 lg:col-start-3 lg:justify-self-end"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    <span className="hidden sm:inline">{w.reach.label}</span>
                  </Link>
                </div>
              </div>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
