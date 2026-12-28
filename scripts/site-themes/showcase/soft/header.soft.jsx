// label: A light header: the logo in a soft circle and the name, the main action as a small rounded button, the sections as a quiet row of soft links that scrolls on a phone
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="border-b border-primary-100 bg-surface text-secondary-900">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3">
                  {b.logo && (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-50 p-1.5">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="44px" priority className="h-full w-full" />
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-lg font-semibold leading-tight sm:text-xl">{b.name}</span>
                </Link>
                <Link
                  href={w.reach.href}
                  target={w.reach.target}
                  aria-label={w.reach.label}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary-700 px-3 text-sm font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800 sm:px-5"
                >
                  <Icon name={w.reach.icon} size="sm" />
                  <span className="hidden sm:inline">{w.reach.label}</span>
                </Link>
              </div>
              <nav aria-label={w.label.sections}>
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
