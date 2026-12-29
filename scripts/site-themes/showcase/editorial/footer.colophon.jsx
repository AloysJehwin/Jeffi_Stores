// label: A colophon on a dark band: the name, the sections between rules, the socials
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-secondary-900 text-white">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl px-5 pb-8 pt-14 text-center sm:px-8 md:pt-20">
                <Link href="#top" className="inline-flex min-h-11 max-w-full items-center justify-center gap-3">
                  {b.logo ? <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="48px" className="h-11 w-11 shrink-0" /> : <BusinessMark className="h-11 w-11 shrink-0" />}
                  <span className="min-w-0 break-words font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl text-balance">{b.name}</span>
                </Link>
                {w.footer_line && <p className="mx-auto mt-4 max-w-xl font-display text-lg italic leading-snug text-white/90 sm:text-xl text-balance">{w.footer_line}</p>}
                <nav aria-label={w.label.sections} className="mt-10 border-y border-white/40">
                  <ul className="flex flex-wrap justify-center">
                    {w.nav.map((n, i) => (
                      <li key={i}>
                        <Link href={n.href} className="inline-flex min-h-11 items-center px-3 text-xs font-semibold uppercase tracking-[0.18em] underline-offset-4 hover:underline sm:px-4">{n.label}</Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <SocialLinks className="mt-6 flex flex-wrap justify-center gap-x-6">
                  {item => (
                    <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center text-sm underline decoration-white/40 underline-offset-4 transition-colors hover:decoration-white">
                      {item.label}
                    </Link>
                  )}
                </SocialLinks>
                <div className="mt-8 flex flex-col items-center gap-2 text-xs uppercase tracking-[0.18em] text-white/90 sm:flex-row sm:justify-between">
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
