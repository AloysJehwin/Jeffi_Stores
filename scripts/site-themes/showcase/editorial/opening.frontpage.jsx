// label: A front page in columns: the headline across, the lead as a standfirst under a heavy rule, the page's sections as a contents list beside it
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-surface text-secondary-900">
              <div className="mx-auto grid max-w-7xl gap-12 px-5 pb-14 pt-8 sm:px-8 sm:pt-12 lg:grid-cols-12 lg:gap-x-0 lg:pb-20 lg:pt-14">
                <div className="lg:col-span-9 lg:pe-12">
                  <Reveal effect="fade-up">
                    <h1 className="break-words font-display text-5xl font-bold leading-[0.98] tracking-tight sm:text-6xl md:text-7xl xl:text-8xl text-balance">{w.headline}</h1>
                  </Reveal>
                  <div className="mt-8 grid gap-8 border-t-4 border-secondary-900 pt-6 md:mt-10 md:grid-cols-12 md:gap-10">
                    <p className="max-w-prose font-display text-xl leading-snug sm:text-2xl md:col-span-7 text-pretty">{w.lead}</p>
                    <div className="md:col-span-5 md:border-s md:border-secondary-900 md:ps-8">
                      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs font-semibold uppercase tracking-[0.18em]">
                        <span className="text-primary-700">{w.eyebrow}</span>
                        {b.location && <span className="text-secondary-900/90">{b.location}</span>}
                      </p>
                      <div className="mt-6 flex flex-wrap gap-3">
                        <Link
                          href={w.reach.href}
                          target={w.reach.target}
                          className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-primary-700 px-6 text-base font-semibold text-white transition-colors hover:bg-primary-800 whitespace-nowrap"
                        >
                          <Icon name={w.reach.icon} size="sm" />
                          {w.cta}
                        </Link>
                        <Link
                          href="#services"
                          className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 border border-secondary-900 px-6 text-base font-semibold text-secondary-900 transition-colors hover:bg-secondary-900 hover:text-white whitespace-nowrap"
                        >
                          {w.cta2}
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
                <aside className="border-t border-secondary-900 pt-6 lg:col-span-3 lg:border-s lg:border-t-0 lg:ps-8 lg:pt-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary-700">{w.label.sections}</p>
                  <ul className="mt-4 border-t border-secondary-900">
                    {w.nav.map((n, i) => (
                      <li key={i} className="border-b border-border-default">
                        <Link href={n.href} className="flex min-h-12 items-center justify-between gap-4 py-2 font-display text-xl transition-colors hover:text-primary-700">
                          {n.label}
                          <Icon name="arrow-right" size="sm" className="shrink-0 text-primary-700 rtl:-scale-x-100" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </aside>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
