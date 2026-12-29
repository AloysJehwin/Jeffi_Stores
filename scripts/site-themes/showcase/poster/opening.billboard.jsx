// label: A billboard: the headline huge across the whole width of a bright block, the tagline and the place as stickers under it, then the lead and the two actions under a thick rule
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-700 text-white">
              <div className="mx-auto max-w-7xl px-5 pb-12 pt-10 sm:px-8 sm:pb-16 sm:pt-14 lg:pb-20 lg:pt-16">
                <Reveal effect="fade-up">
                  <h1 className="break-words font-display text-4xl/[0.92] font-normal uppercase tracking-tight sm:text-7xl/[0.88] lg:text-8xl/[0.86] text-balance">{w.headline}</h1>
                </Reveal>
                <p className="mt-6 flex flex-wrap gap-2">
                  <span className="bg-secondary-900 px-3 py-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-accent-400">{w.eyebrow}</span>
                  {b.location && (
                    <span className="inline-flex items-center gap-1.5 bg-white px-3 py-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-secondary-900">
                      <Icon name="map-pin" size="xs" />
                      {b.location}
                    </span>
                  )}
                </p>
                <div className="mt-8 flex flex-col gap-6 border-t-8 border-accent-400 pt-6 sm:mt-10 sm:gap-8 sm:pt-8 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
                  <p className="max-w-prose text-lg leading-relaxed text-white/90 sm:text-xl text-pretty">{w.lead}</p>
                  <div className="flex flex-wrap gap-3 lg:shrink-0">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-accent-400 px-6 py-2 text-center font-display text-xl/[1] font-normal uppercase text-secondary-900 transition-colors hover:bg-white sm:grow-0 sm:basis-auto sm:whitespace-nowrap"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-secondary-900 px-6 py-2 text-center font-display text-xl/[1] font-normal uppercase text-white transition-colors hover:bg-white hover:text-secondary-900 sm:grow-0 sm:basis-auto sm:whitespace-nowrap"
                    >
                      {w.cta2}
                      <Icon name="arrow-right" size="sm" className="rtl:-scale-x-100" />
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
