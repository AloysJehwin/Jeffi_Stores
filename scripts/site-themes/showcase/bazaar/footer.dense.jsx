// label: A dark footer: the name and closing line beside the sections in columns
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="bg-secondary-900 text-white">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl px-4 pb-6 pt-12 sm:px-6 md:pt-14">
                <div className="grid gap-8 md:grid-cols-12 md:gap-10">
                  <div className="min-w-0 md:col-span-5">
                    <Link href="#top" className="inline-flex min-h-11 max-w-full items-center gap-2.5">
                      {b.logo ? (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white p-1">
                          <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="40px" className="h-full w-full" />
                        </span>
                      ) : (
                        <BusinessMark className="h-10 w-10 shrink-0 rounded-md" />
                      )}
                      <span className="min-w-0 break-words font-display text-2xl font-extrabold leading-tight text-balance">{b.name}</span>
                    </Link>
                    {w.footer_line && <p className="mt-3 max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.footer_line}</p>}
                  </div>
                  <nav aria-label={w.label.sections} className="md:col-span-7">
                    <ul className="columns-2 gap-x-6 sm:columns-3">
                      {w.nav.map((n, i) => (
                        <li key={i} className="break-inside-avoid">
                          <Link href={n.href} className="inline-flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline">{n.label}</Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </div>
                <div className="mt-10 flex flex-col gap-3 border-t border-white/20 pt-5 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <SocialLinks className="flex flex-wrap gap-x-5">
                    {item => (
                      <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center font-semibold underline decoration-white/40 underline-offset-4 transition-colors hover:decoration-white">
                        {item.label}
                      </Link>
                    )}
                  </SocialLinks>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-white/90">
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
