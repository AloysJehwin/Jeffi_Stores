// label: A running ticker strip over a light page, the headline big and bold beside a tinted panel with the lead and the actions
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-surface text-secondary-900">
              <div aria-hidden="true" className="bg-accent-400 py-2.5 text-secondary-900">
                <Marquee speed="normal" direction="left" pauseOnHover>
                  <span className="flex items-center gap-5 px-3 font-display text-lg font-extrabold sm:text-xl">
                    {w.cta}
                    <Icon name="sparkle" size="sm" />
                    {w.cta}
                    <Icon name="sparkle" size="sm" />
                    {w.cta}
                    <Icon name="sparkle" size="sm" />
                  </span>
                </Marquee>
              </div>
              <div className="mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-6 md:grid md:grid-cols-12 md:items-center md:gap-10 md:pb-16 md:pt-14">
                <div className="md:col-span-7">
                  <Reveal effect="fade-up">
                    <h1 className="break-words font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  </Reveal>
                  <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-bold text-primary-700">
                    <span>{w.eyebrow}</span>
                    {b.location && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary-700" />}
                    {b.location && <span>{b.location}</span>}
                  </p>
                </div>
                <div className="mt-8 rounded-lg bg-primary-50 p-5 sm:p-6 md:col-span-5 md:mt-0">
                  <p className="max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.lead}</p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-md bg-primary-700 px-5 text-base font-bold text-white transition-colors hover:bg-primary-800"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-md border-2 border-primary-700 bg-surface px-5 text-base font-bold text-primary-700 transition-colors hover:bg-primary-700 hover:text-white"
                    >
                      {w.cta2}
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
