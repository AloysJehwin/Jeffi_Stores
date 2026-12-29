// label: A warm dark footer: the name, the sections, the socials under a stitched line
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-secondary-900 text-white">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl px-5 pb-8 pt-14 sm:px-8 md:pt-20">
                <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between md:gap-12">
                  <div className="max-w-md">
                    <Link href="#top" className="inline-flex min-h-11 max-w-full items-center gap-3">
                      {b.logo ? (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white p-1.5">
                          <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="48px" className="h-full w-full" />
                        </span>
                      ) : (
                        <BusinessMark className="h-12 w-12 shrink-0 rounded-full" />
                      )}
                      <span className="min-w-0 break-words font-display text-3xl font-medium leading-tight text-balance">{b.name}</span>
                    </Link>
                    {w.footer_line && <p className="mt-4 max-w-prose font-display text-lg italic leading-snug text-white/90 text-pretty">{w.footer_line}</p>}
                  </div>
                  <nav aria-label={w.label.sections}>
                    <ul className="flex flex-wrap gap-x-1 md:max-w-sm md:justify-end">
                      {w.nav.map((n, i) => (
                        <li key={i}>
                          <Link href={n.href} className="inline-flex min-h-11 items-center px-2 font-display text-base italic underline-offset-4 hover:underline">{n.label}</Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </div>
                <div className="mt-10 border-t border-dashed border-white/30 pt-6">
                  <SocialLinks className="flex flex-wrap gap-x-6">
                    {item => (
                      <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center text-sm underline decoration-white/40 underline-offset-4 transition-colors hover:decoration-white">
                        {item.label}
                      </Link>
                    )}
                  </SocialLinks>
                  <div className="mt-4 flex flex-col gap-2 text-sm text-white/90 sm:flex-row sm:items-center sm:justify-between">
                    <p className="min-w-0 max-w-full break-words">© {b.year} {b.name}</p>
                    <Link href="#top" className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                      {w.label.backToTop}
                      <Icon name="arrow-right" size="xs" className="-rotate-90" />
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
