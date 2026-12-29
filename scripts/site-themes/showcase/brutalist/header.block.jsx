// label: A heavy bar with numbered sections
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="border-b-4 border-secondary-900 bg-surface">
              <div className="mx-auto flex min-h-16 max-w-7xl items-stretch justify-between gap-3 md:min-h-20">
                <Link href="#top" className="flex min-w-0 items-center gap-3 py-3 pe-2 ps-4 sm:ps-6 md:border-e-2 md:border-secondary-900 md:pe-6">
                  {b.logo ? (
                    <span className="block h-11 w-11 shrink-0 overflow-hidden border-2 border-secondary-900 bg-white">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" priority />
                    </span>
                  ) : (
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center border-2 border-secondary-900 bg-primary-500 font-display text-xl font-bold uppercase text-secondary-900">{b.initial}</span>
                  )}
                  <span className="line-clamp-2 break-words font-display text-base font-bold uppercase leading-tight tracking-tight text-secondary-900 sm:text-lg lg:text-xl">{b.name}</span>
                </Link>
                <nav aria-label={w.label.sections} className="hidden flex-1 items-stretch justify-center lg:flex">
                  {w.nav.map((n, i) => (
                    <Link key={i} href={n.href} className="group flex items-center gap-2 border-s-2 border-secondary-900 px-4 font-mono text-sm uppercase tracking-widest text-secondary-900 first:border-s-0 hover:bg-accent-500 xl:px-6">
                      <span className="text-xs text-foreground-muted group-hover:text-secondary-900">{`0${i + 1}`}</span>
                      <span className="font-bold">{n.label}</span>
                    </Link>
                  ))}
                </nav>
                <div className="flex shrink-0 items-center py-3 pe-4 sm:pe-6 md:border-s-2 md:border-secondary-900 md:ps-6">
                  <span className="relative inline-block">
                    <span aria-hidden="true" className="absolute inset-0 translate-x-1.5 translate-y-1.5 bg-secondary-900" />
                    <Link href={w.reach.href} target={w.reach.target} className="relative flex min-h-11 items-center gap-2 border-2 border-secondary-900 bg-primary-500 px-3 font-mono text-sm font-bold uppercase tracking-wider text-secondary-900 transition-transform hover:translate-x-1 hover:translate-y-1 sm:px-5">
                      <Icon name={w.reach.icon} size="sm" strokeWidth={2.5} className="text-secondary-900" />
                      <span>{w.reach.label}</span>
                    </Link>
                  </span>
                </div>
              </div>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
