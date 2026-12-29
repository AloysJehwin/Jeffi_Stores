// label: A quiet bar with the name
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="w-full border-b border-border-default bg-surface md:sticky md:top-0 md:z-40">
              <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 md:h-[72px] lg:px-8">
                <Link href="#top" className="flex min-h-11 min-w-0 items-center gap-3 text-foreground">
                  {b.logo ? (
                    <span className="block w-9 shrink-0 overflow-hidden rounded-sm">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="36px" priority />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border-default font-display text-base font-semibold tracking-tight text-foreground">
                      {b.initial}
                    </span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-base font-semibold leading-tight tracking-tight sm:text-lg">{b.name}</span>
                </Link>
                <nav aria-label={w.label.sections} className="hidden items-center gap-1 lg:flex">
                  {w.nav.map((n, i) => (
                    <Link key={i} href={n.href} className="flex min-h-11 items-center px-3 text-xs font-medium uppercase tracking-[0.16em] text-foreground-secondary transition-colors hover:text-accent-700">
                      {n.label}
                    </Link>
                  ))}
                </nav>
                <Link
                  href={w.reach.href}
                  target={w.reach.target}
                  className="flex h-11 shrink-0 items-center justify-center gap-2 bg-primary-700 px-4 text-white transition-colors hover:bg-primary-800 sm:px-5"
                >
                  <Icon name={w.reach.icon} size="sm" strokeWidth={1.5} />
                  <span className="text-xs font-semibold uppercase tracking-[0.16em]">{w.reach.label}</span>
                </Link>
              </div>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
