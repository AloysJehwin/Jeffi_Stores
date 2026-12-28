// label: The logo, or else the initial, as a monogram in a thin double square frame set on a hairline, the headline centred under it on a dark band
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-secondary-900 text-white">
              <div className="mx-auto max-w-5xl border-b border-primary-300/40 px-5 pb-20 pt-14 text-center sm:px-8 sm:pb-28 sm:pt-20 lg:pb-32 lg:pt-24">
                <Reveal effect="fade">
                  <div className="flex items-center justify-center gap-5 sm:gap-8">
                    <span aria-hidden="true" className="h-px max-w-[10rem] flex-1 bg-primary-300/40" />
                    <div className="h-24 w-24 shrink-0 border border-primary-300/60 p-1.5 sm:h-32 sm:w-32 lg:h-36 lg:w-36">
                      <div className="flex h-full w-full items-center justify-center border border-primary-300/40">
                        {b.logo ? (
                          <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="96px" priority className="h-14 w-14 sm:h-20 sm:w-20 lg:h-24 lg:w-24" />
                        ) : (
                          <span aria-hidden="true" className="font-display text-5xl font-light uppercase leading-none text-primary-300 sm:text-6xl lg:text-7xl">{b.initial}</span>
                        )}
                      </div>
                    </div>
                    <span aria-hidden="true" className="h-px max-w-[10rem] flex-1 bg-primary-300/40" />
                  </div>
                  <h1 className="mx-auto mt-12 max-w-4xl break-words font-display text-3xl font-light uppercase leading-[1.15] tracking-[0.12em] sm:mt-14 sm:text-5xl lg:text-6xl text-balance">{w.headline}</h1>
                  <p className="mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium uppercase tracking-[0.24em] text-primary-300">
                    <span>{w.eyebrow}</span>
                    {b.location && <span aria-hidden="true">·</span>}
                    {b.location && <span>{b.location}</span>}
                  </p>
                  <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-white/90 sm:text-lg text-pretty">{w.lead}</p>
                  <div className="mt-10 flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-8">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 max-w-full items-center justify-center gap-3 border border-primary-300 px-7 py-3 text-center text-xs font-medium uppercase tracking-[0.24em] text-primary-300 transition-colors hover:bg-primary-300 hover:text-secondary-900"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 text-center text-xs font-medium uppercase tracking-[0.24em] text-white/90 underline decoration-primary-300/60 underline-offset-8 transition-colors hover:text-primary-300"
                    >
                      {w.cta2}
                      <Icon name="arrow-right" size="xs" className="rtl:-scale-x-100" />
                    </Link>
                  </div>
                </Reveal>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
