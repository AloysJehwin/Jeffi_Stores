// label: A footer with the name, a closing line and the sections
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="border-t border-border-default bg-surface text-foreground">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl px-5 sm:px-8">
                <div className="grid grid-cols-1 gap-12 py-16 md:grid-cols-12 md:gap-8 md:py-24">
                  <div className="md:col-span-7">
                    <div className="flex items-center gap-3">
                      {b.logo ? (
                        <div className="w-10 shrink-0 overflow-hidden rounded-md">
                          <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="40px" />
                        </div>
                      ) : (
                        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-700 font-display text-base text-white">{b.initial}</span>
                      )}
                      <span className="break-words font-display text-xl tracking-tight text-foreground">{b.name}</span>
                    </div>
                    <p className="mt-6 max-w-md font-display text-2xl leading-snug tracking-tight text-foreground sm:text-3xl text-pretty">{w.footer_line}</p>
                  </div>
                  <nav aria-label={w.label.sections} className="md:col-span-5">
                    <p className="text-xs font-medium uppercase tracking-[0.18em] text-foreground-muted">{w.label.sections}</p>
                    <ul className="mt-4 divide-y divide-border-default border-y border-border-default">
                      {w.nav.map((n, i) => (
                        <li key={i}>
                          <Link href={n.href} className="flex min-h-12 items-center justify-between gap-4 py-2 text-base text-foreground hover:text-primary-700">
                            {n.label}
                            <Icon name="arrow-right" size="sm" className="text-accent-700" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </div>
                <div className="flex flex-col gap-4 border-t border-border-default py-6 sm:flex-row sm:items-center sm:justify-between">
                  <SocialLinks className="flex flex-wrap">
                    {item => (
                      <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center pe-5 text-xs font-medium uppercase tracking-[0.18em] text-foreground-secondary hover:text-accent-700">
                        {item.label}
                      </Link>
                    )}
                  </SocialLinks>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <small className="text-sm text-foreground-muted">
                      © {b.year} {b.name}
                    </small>
                    <Link href="#top" className="inline-flex min-h-11 items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-foreground-muted hover:text-foreground">
                      {w.label.backToTop}
                      <Icon name="arrow-up-right" size="xs" />
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </Business>
        </footer>
      )}
    </Words>
  )
}
