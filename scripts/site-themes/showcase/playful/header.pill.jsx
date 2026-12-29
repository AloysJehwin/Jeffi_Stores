// label: A rounded floating bar with the name beside a tilted logo tile, the sections and the main button
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="w-full bg-primary-50 px-3 pb-3 pt-3 sm:px-5 sm:pb-4 sm:pt-4">
              <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 rounded-full bg-white py-2 pe-2 ps-2 shadow-lg shadow-primary-900/10 ring-1 ring-primary-900/5 sm:ps-3">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3 rounded-full pe-2">
                  {b.logo ? (
                    <span className="flex h-11 w-11 shrink-0 -rotate-3 items-center justify-center overflow-hidden rounded-2xl bg-white p-1 ring-2 ring-primary-100">
                      <Image src={b.logo} alt="" fit="contain" sizes="44px" priority className="h-full w-full" />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-accent-400 font-display text-xl font-bold text-secondary-900 shadow-md shadow-primary-900/10">
                      {b.initial}
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-base font-bold leading-tight text-secondary-900 sm:text-lg">{b.name}</span>
                </Link>
                <nav aria-label={w.label.sections} className="hidden items-center gap-1 lg:flex">
                  {w.nav.map((n, i) => (
                    <Link key={i} href={n.href} className="flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-secondary-900 transition hover:bg-primary-50">
                      {n.label}
                    </Link>
                  ))}
                </nav>
                <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-primary-700 px-5 text-sm font-bold text-white shadow-md shadow-primary-900/20 transition hover:bg-primary-800">
                  <Icon name={w.reach.icon} size="sm" />
                  <span>{w.reach.label}</span>
                </Link>
              </div>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
