// label: A slim glass footer
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <footer className="relative overflow-hidden bg-surface px-3 pb-6 pt-4 sm:px-5 sm:pb-8">
          <Business>
            {b => (
              <div className="mx-auto max-w-6xl rounded-[2rem] border border-white/70 bg-gradient-to-br from-primary-100 via-white to-accent-100 p-6 shadow-lg shadow-primary-900/10 sm:p-10">
                <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
                  <div className="max-w-md">
                    <div className="flex items-center gap-3">
                      {b.logo ? (
                        <div className="w-11 shrink-0 overflow-hidden rounded-full bg-white">
                          <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="44px" />
                        </div>
                      ) : (
                        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 font-display text-lg font-bold text-white">
                          {b.initial}
                        </span>
                      )}
                      <span className="break-words font-display text-xl font-semibold tracking-tight text-secondary-900">{b.name}</span>
                    </div>
                    <p className="mt-5 text-base leading-relaxed text-secondary-700 text-pretty">{w.footer_line}</p>
                  </div>
                  <SocialLinks className="flex flex-wrap gap-x-5">
                    {item => (
                      <Link href={item.href} target="_blank" className="inline-flex min-h-11 items-center text-sm font-semibold text-secondary-800 hover:text-primary-700">
                        {item.label}
                      </Link>
                    )}
                  </SocialLinks>
                </div>
                <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-primary-200 pt-5">
                  <small className="text-sm text-secondary-600">
                    © {b.year} {b.name}
                  </small>
                  <Link href="#top" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-secondary-800 hover:text-primary-700">
                    {w.label.backToTop}
                    <Icon name="arrow-up-right" size="xs" />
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
