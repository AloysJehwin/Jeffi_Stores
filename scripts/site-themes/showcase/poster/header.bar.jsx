// label: A solid dark bar: the name in tall capitals at the start, the main action as a loud square button at the end, the sections as a row of capitals; on a phone a square menu button beside the action opens them as a list of big capitals
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="relative bg-secondary-900 text-white">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 px-5 sm:gap-x-6 sm:px-8">
                <Link href="#top" className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 xl:max-w-md xl:flex-initial">
                  {b.logo && <Image src={b.logo} alt="" aspect="1:1" fit="contain" sizes="44px" priority className="h-11 w-11 shrink-0 bg-white" />}
                  <span className="line-clamp-2 min-w-0 break-words font-display text-3xl/[0.9] font-normal uppercase tracking-tight lg:text-4xl/[0.9]">{b.name}</span>
                </Link>
                <Link
                  href={w.reach.href}
                  target={w.reach.target}
                  aria-label={w.reach.label}
                  className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 bg-accent-400 px-3 font-display text-xl/[1] font-normal uppercase text-secondary-900 transition-colors hover:bg-white sm:px-5 xl:order-last"
                >
                  <Icon name={w.reach.icon} size="sm" />
                  <span className="hidden sm:inline">{w.reach.label}</span>
                </Link>
                <span aria-hidden="true" className="h-12 w-12 shrink-0 md:hidden" />
                <nav aria-label={w.label.sections} className="-mx-5 hidden grow basis-full border-t-4 border-primary-700 sm:-mx-8 md:block xl:mx-0 xl:min-w-0 xl:flex-1 xl:basis-auto xl:border-t-0">
                  <div className="flex overflow-x-auto px-2 [scrollbar-width:none] sm:px-5 xl:px-0">
                    {w.nav.map((n, i) => (
                      <Link
                        key={i}
                        href={n.href}
                        className="inline-flex min-h-12 shrink-0 items-center whitespace-nowrap px-3 font-display text-lg/[1] font-normal uppercase tracking-wide transition-colors hover:bg-primary-700 xl:first:ms-auto"
                      >
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </div>
              <details className="group md:hidden">
                <summary aria-label={w.label.sections} className="absolute end-5 top-2 flex h-12 w-12 cursor-pointer list-none items-center justify-center border-2 border-white text-white transition-colors group-open:bg-white group-open:text-secondary-900 sm:end-8 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="flex w-5 flex-col gap-1">
                    <span className="h-0.5 rounded-full bg-current transition group-open:translate-y-1.5 group-open:rotate-45" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:opacity-0" />
                    <span className="h-0.5 rounded-full bg-current transition group-open:-translate-y-1.5 group-open:-rotate-45" />
                  </span>
                </summary>
                <nav aria-label={w.label.sections} className="border-t-4 border-primary-700">
                  <div className="flex flex-col px-5 py-2 sm:px-8">
                    {w.nav.map((n, i) => (
                      <Link key={i} href={n.href} className="flex min-h-12 items-center border-b border-white/15 font-display text-2xl/[1] font-normal uppercase tracking-wide transition-colors last:border-b-0 hover:bg-primary-700">
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </details>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
