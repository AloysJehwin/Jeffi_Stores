// label: A tinted footer under a scalloped edge with the name, the sections, the socials and back to top
// needs:
export default function Section() {
  const DOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44]
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <footer className="bg-white">
              <div aria-hidden="true" className="flex justify-center overflow-hidden">
                {DOTS.map(d => (
                  <span key={d} className="h-12 w-12 shrink-0 rounded-full bg-primary-50 sm:h-16 sm:w-16" />
                ))}
              </div>
              <div className="-mt-6 bg-primary-50 px-5 pb-8 pt-10 sm:-mt-8 sm:px-8 md:pt-14">
                <div className="mx-auto max-w-6xl">
                  <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:justify-between lg:gap-16">
                    <div className="max-w-md">
                      <div className="flex items-center gap-3">
                        {b.logo ? (
                          <span className="flex h-12 w-12 shrink-0 -rotate-6 items-center justify-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-md shadow-primary-900/10">
                            <Image src={b.logo} alt="" fit="contain" sizes="48px" className="h-full w-full" />
                          </span>
                        ) : (
                          <span aria-hidden="true" className="flex h-12 w-12 shrink-0 -rotate-6 items-center justify-center rounded-2xl bg-accent-400 font-display text-xl font-bold text-secondary-900 shadow-md shadow-primary-900/10">
                            {b.initial}
                          </span>
                        )}
                        <span className="min-w-0 font-display text-2xl font-bold leading-tight text-secondary-900 break-words">{b.name}</span>
                      </div>
                      <p className="mt-4 max-w-prose text-base text-secondary-900/80 text-pretty">{w.footer_line}</p>
                    </div>
                    <div className="flex flex-col gap-4 lg:max-w-md lg:items-end">
                      <nav aria-label={w.label.sections} className="flex flex-wrap gap-2 lg:justify-end">
                        {w.nav.map((n, i) => (
                          <Link key={i} href={n.href} className="inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-bold text-secondary-900 shadow-sm shadow-primary-900/5 transition hover:-rotate-2 hover:bg-accent-100">
                            {n.label}
                          </Link>
                        ))}
                      </nav>
                      <SocialLinks className="flex flex-wrap gap-2 lg:justify-end">
                        {item => (
                          <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center rounded-full bg-primary-700 px-4 text-sm font-bold text-white transition hover:bg-primary-800">
                            {item.label}
                          </Link>
                        )}
                      </SocialLinks>
                    </div>
                  </div>
                  <div className="mt-12 flex flex-col-reverse items-start gap-3 border-t-2 border-dashed border-primary-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
                    <small className="text-sm text-secondary-900/80">
                      © {b.year} {b.name}
                    </small>
                    <Link href="#top" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-secondary-900 shadow-sm shadow-primary-900/5 transition hover:bg-accent-100">
                      <Icon name="chevron-down" size="xs" className="rotate-180" />
                      {w.label.backToTop}
                    </Link>
                  </div>
                </div>
              </div>
            </footer>
          )}
        </Business>
      )}
    </Words>
  )
}
