// label: A dark footer: the name centred in spaced capitals, the closing line, the sections between thin rules, the socials, the year and back to top
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-secondary-900 text-white">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl px-5 pb-8 pt-16 text-center sm:px-8 md:pt-24">
                <Link href="#top" className="inline-flex min-h-11 max-w-full flex-col items-center justify-center gap-4">
                  {b.logo && <Image src={b.logo} alt="" aspect="1:1" fit="contain" sizes="48px" className="h-12 w-12 shrink-0" />}
                  <span className="min-w-0 max-w-full break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.28em] sm:text-3xl text-balance">{b.name}</span>
                </Link>
                <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-300" />
                {w.footer_line && <p className="mx-auto mt-6 max-w-xl font-display text-lg font-light leading-snug text-white/90 sm:text-xl text-balance">{w.footer_line}</p>}
                <nav aria-label={w.label.sections} className="mt-12 border-y border-primary-300/40 md:mt-14">
                  <ul className="flex flex-wrap justify-center sm:gap-x-2">
                    {w.nav.map((n, i) => (
                      <li key={i}>
                        <Link href={n.href} className="inline-flex min-h-12 items-center px-3 text-xs font-medium uppercase tracking-[0.24em] text-white/90 transition-colors hover:text-primary-300 sm:px-4">{n.label}</Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <SocialLinks className="mt-6 flex flex-wrap justify-center gap-x-8">
                  {item => (
                    <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center text-xs font-medium uppercase tracking-[0.24em] text-primary-300 underline decoration-primary-300/40 underline-offset-8 transition-colors hover:decoration-primary-300">
                      {item.label}
                    </Link>
                  )}
                </SocialLinks>
                <div className="mt-10 flex flex-col items-center gap-2 text-xs uppercase tracking-[0.24em] text-white/90 sm:flex-row sm:justify-between">
                  <p className="min-w-0 max-w-full break-words">© {b.year} {b.name}</p>
                  <Link href="#top" className="inline-flex min-h-11 items-center gap-2 transition-colors hover:text-primary-300">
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
