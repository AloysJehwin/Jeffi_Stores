// label: A string of bunting across a tinted band, the headline large under it with the two actions and the maker's line
// needs:
export default function Section() {
  const FLAGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="overflow-hidden bg-primary-50 text-secondary-900">
              <div aria-hidden="true" className="relative">
                <span className="absolute inset-x-0 top-3 border-t border-secondary-900/40" />
                <div className="flex justify-center gap-1.5 pt-3 sm:gap-2">
                  {FLAGS.map(f => (
                    <span key={f} className="h-8 w-7 shrink-0 bg-primary-700 [clip-path:polygon(0_0,100%_0,50%_100%)] even:bg-accent-700 sm:h-10 sm:w-9" />
                  ))}
                </div>
              </div>
              <div className="mx-auto max-w-5xl px-5 pb-16 pt-10 sm:px-8 md:pb-24 md:pt-14">
                <Reveal effect="fade-up">
                  <h1 className="max-w-4xl break-words font-display text-5xl font-medium leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                  <p className="mt-6 max-w-prose text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
                </Reveal>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg bg-primary-700 px-6 text-base font-semibold text-white transition-colors hover:bg-primary-800 sm:grow-0 sm:basis-auto"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg border-2 border-primary-700 bg-surface px-6 text-base font-semibold text-primary-700 transition-colors hover:bg-primary-700 hover:text-white sm:grow-0 sm:basis-auto"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <p className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-primary-700/40 pt-5 font-display text-lg italic text-secondary-900/90">
                  <span>{w.eyebrow}</span>
                  {b.location && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary-700" />}
                  {b.location && <span>{b.location}</span>}
                </p>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
