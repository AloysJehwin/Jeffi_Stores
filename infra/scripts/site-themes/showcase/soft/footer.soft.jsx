// label: A pastel footer: the name and closing line centred, the sections as soft links
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-primary-100 text-secondary-900">
          <Business>
            {b => (
              <div className="mx-auto max-w-5xl px-5 pb-8 pt-14 text-center sm:px-8 md:pt-16">
                <Link href="#top" className="inline-flex min-h-11 max-w-full items-center justify-center gap-3">
                  {b.logo ? (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white p-1.5">
                      <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="48px" className="h-full w-full" />
                    </span>
                  ) : (
                    <BusinessMark className="h-12 w-12 shrink-0 rounded-full" />
                  )}
                  <span className="min-w-0 break-words font-display text-2xl font-semibold leading-tight text-balance">{b.name}</span>
                </Link>
                {w.footer_line && <p className="mx-auto mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.footer_line}</p>}
                <nav aria-label={w.label.sections} className="mt-8">
                  <ul className="flex flex-wrap justify-center gap-x-1 gap-y-1">
                    {w.nav.map((n, i) => (
                      <li key={i}>
                        <Link href={n.href} className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium transition-colors hover:bg-white">{n.label}</Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <SocialLinks className="mt-4 flex flex-wrap justify-center gap-x-5">
                  {item => (
                    <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center text-sm font-semibold underline decoration-secondary-900/30 underline-offset-4 transition-colors hover:decoration-secondary-900">
                      {item.label}
                    </Link>
                  )}
                </SocialLinks>
                <div className="mt-8 flex flex-col items-center gap-1 border-t border-secondary-900/10 pt-6 text-sm text-secondary-900/90 sm:flex-row sm:justify-between">
                  <p className="min-w-0 max-w-full break-words">© {b.year} {b.name}</p>
                  <Link href="#top" className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                    {w.label.backToTop}
                    <Icon name="arrow-right" size="xs" className="-rotate-90" />
                  </Link>
                </div>
              </div>
            )}
          </Business>
        </footer>
      )}
    </Words>
  )
}
