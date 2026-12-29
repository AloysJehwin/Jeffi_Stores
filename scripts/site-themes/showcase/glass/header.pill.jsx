// label: Floating glass bar
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="w-full px-3 pt-3 sm:px-5 md:sticky md:top-0 md:z-40">
              <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 rounded-full border border-white/70 bg-white/70 ps-2 pe-1.5 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:h-16 sm:ps-3">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3 text-secondary-900">
                  {b.logo ? (
                    <span className="block w-10 shrink-0 overflow-hidden rounded-full bg-white">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="40px" priority />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 font-display text-base font-bold text-white">
                      {b.initial}
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-base font-semibold leading-tight tracking-tight sm:text-lg">{b.name}</span>
                </Link>
                <nav aria-label={w.label.sections} className="hidden items-center gap-1 lg:flex">
                  {w.nav.map((n, i) => (
                    <Link key={i} href={n.href} className="flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-secondary-800 transition hover:bg-white/80 hover:text-primary-700">
                      {n.label}
                    </Link>
                  ))}
                </nav>
                <Link
                  href={w.reach.href}
                  target={w.reach.target}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary-700 px-4 text-sm font-semibold text-white shadow-md shadow-primary-900/20 transition hover:bg-primary-800 sm:px-5 whitespace-nowrap"
                >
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
