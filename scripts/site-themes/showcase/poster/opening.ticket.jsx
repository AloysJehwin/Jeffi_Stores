// label: A ticket: a bright block between thick dark bands holds the headline, the lead and the two actions; the tagline and the place sit on tear-off stubs past a dashed cut, along the bottom on a phone and down the side on wide screens
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-surface px-3 py-8 text-secondary-900 sm:px-8 sm:py-12 lg:py-16">
              <div className="mx-auto flex max-w-7xl flex-col border-y-8 border-secondary-900 md:flex-row">
                <div className="min-w-0 flex-1 bg-primary-700 px-5 py-10 text-white sm:px-10 sm:py-14 lg:px-14 lg:py-16">
                  <Reveal effect="fade-up">
                    <h1 className="break-words font-display text-4xl/[0.92] font-normal uppercase tracking-tight sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.headline}</h1>
                  </Reveal>
                  <p className="mt-6 max-w-prose text-lg leading-relaxed text-white/90 sm:text-xl text-pretty">{w.lead}</p>
                  <div className="mt-8 flex flex-wrap gap-3">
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
                <div className="flex border-t-4 border-dashed border-secondary-900 bg-accent-400 text-secondary-900 md:w-56 md:flex-col md:border-s-4 md:border-t-0 lg:w-64">
                  <p className="flex min-w-0 flex-1 items-center gap-2 px-4 py-5 font-display text-xl/[1.05] font-normal uppercase tracking-wide sm:px-6 md:py-8 lg:text-2xl/[1.05]">
                    <Icon name="sparkle" size="sm" className="shrink-0" />
                    <span className="min-w-0 break-words">{w.eyebrow}</span>
                  </p>
                  {b.location && (
                    <p className="flex min-w-0 flex-1 items-center gap-2 border-s-4 border-dashed border-secondary-900 px-4 py-5 font-display text-xl/[1.05] font-normal uppercase tracking-wide sm:px-6 md:border-s-0 md:border-t-4 md:py-8 lg:text-2xl/[1.05]">
                      <Icon name="map-pin" size="sm" className="shrink-0" />
                      <span className="min-w-0 break-words">{b.location}</span>
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
