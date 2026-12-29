// label: A dark footer with the name huge over the closing line, the sections in tall capitals and the socials as loud stickers under a thick bright rule, then the year and back to top
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-secondary-900 text-white">
          <Business>
            {b => (
              <div className="mx-auto max-w-7xl px-5 pb-8 pt-16 sm:px-8 md:pt-24">
                <Link href="#top" className="flex max-w-full items-start gap-4">
                  {b.logo && <Image src={b.logo} alt="" aspect="1:1" fit="contain" sizes="64px" className="mt-1 h-14 w-14 shrink-0 bg-white sm:h-16 sm:w-16" />}
                  <span className="min-w-0 break-words font-display text-5xl/[0.85] font-normal uppercase tracking-tight sm:text-7xl/[0.85] lg:text-8xl/[0.85] text-balance">{b.name}</span>
                </Link>
                {w.footer_line && <p className="mt-6 max-w-prose text-lg leading-relaxed text-white/90 sm:text-xl text-pretty">{w.footer_line}</p>}
                <div className="mt-12 flex flex-col gap-8 border-t-8 border-primary-700 pt-8 lg:flex-row lg:items-start lg:justify-between">
                  <nav aria-label={w.label.sections}>
                    <ul className="flex flex-wrap gap-x-6 gap-y-1">
                      {w.nav.map((n, i) => (
                        <li key={i}>
                          <Link href={n.href} className="inline-flex min-h-11 items-center font-display text-xl/[1] font-normal uppercase tracking-wide transition-colors hover:text-accent-400">{n.label}</Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                  <SocialLinks className="flex flex-wrap gap-2">
                    {item => (
                      <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center bg-accent-400 px-4 font-display text-lg/[1] font-normal uppercase tracking-wide text-secondary-900 transition-colors hover:bg-white">
                        {item.label}
                      </Link>
                    )}
                  </SocialLinks>
                </div>
                <div className="mt-10 flex flex-col gap-2 text-sm text-white/90 sm:flex-row sm:items-center sm:justify-between">
                  <p className="min-w-0 break-words">© {b.year} {b.name}</p>
                  <Link href="#top" className="inline-flex min-h-11 items-center gap-2 self-start font-display text-lg/[1] font-normal uppercase tracking-wide text-white transition-colors hover:text-accent-400 sm:self-auto">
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
