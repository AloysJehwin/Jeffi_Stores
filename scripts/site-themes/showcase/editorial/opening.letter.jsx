// label: A letter on a sheet of paper: a large serif headline, the lead with a drop cap, signed with the name in italic
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-50 py-6 text-secondary-900 sm:px-8 sm:py-12 lg:py-16">
              <div className="mx-auto max-w-3xl border-y border-border-default bg-surface px-5 py-10 sm:border sm:px-12 sm:py-14 lg:px-16 lg:py-16">
                <Reveal effect="fade-up">
                  <h1 className="break-words font-display text-5xl font-normal leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  <p className="mt-8 max-w-prose text-lg leading-relaxed sm:text-xl text-pretty first-letter:float-start first-letter:me-3 first-letter:mt-1 first-letter:font-display first-letter:text-7xl first-letter:font-bold first-letter:leading-[0.8] first-letter:text-primary-700">{w.lead}</p>
                </Reveal>
                <div className="mt-10 border-t border-border-default pt-6">
                  <p className="break-words font-display text-3xl italic leading-tight sm:text-4xl">{b.name}</p>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90">
                    <span>{w.eyebrow}</span>
                    {b.location && <span aria-hidden="true">·</span>}
                    {b.location && <span>{b.location}</span>}
                  </p>
                </div>
                <div className="mt-10 flex flex-wrap gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-primary-700 px-7 text-base font-semibold text-white transition-colors hover:bg-primary-800 sm:grow-0 sm:basis-auto whitespace-nowrap"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 border border-secondary-900 px-7 text-base font-semibold text-secondary-900 transition-colors hover:bg-secondary-900 hover:text-white sm:grow-0 sm:basis-auto whitespace-nowrap"
                  >
                    {w.cta2}
                    <Icon name="arrow-right" size="sm" className="rtl:-scale-x-100" />
                  </Link>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
