// label: The headline centred on the white page with large pastel round shapes drifting behind it, the two rounded actions and the maker's line as soft chips
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="relative overflow-hidden bg-surface px-5 pb-16 pt-14 text-center text-secondary-900 sm:px-8 md:pb-24 md:pt-20">
              <span aria-hidden="true" className="absolute -start-24 -top-24 h-72 w-72 rounded-full bg-primary-50 sm:h-96 sm:w-96" />
              <span aria-hidden="true" className="absolute -bottom-32 -end-24 h-80 w-80 rounded-full bg-accent-50 sm:h-[28rem] sm:w-[28rem]" />
              <span aria-hidden="true" className="absolute end-[14%] top-12 hidden h-16 w-16 rounded-full bg-primary-100 md:block" />
              <div className="relative mx-auto max-w-3xl">
                <Reveal effect="fade-up">
                  <h1 className="break-words font-display text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.headline}</h1>
                  <p className="mx-auto mt-6 max-w-prose text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
                </Reveal>
                <div className="mt-9 flex flex-wrap justify-center gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-full bg-primary-700 px-7 text-base font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800 sm:grow-0 sm:basis-auto"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-semibold text-primary-700 shadow-md shadow-primary-900/10 ring-1 ring-primary-100 transition-shadow hover:shadow-lg sm:grow-0 sm:basis-auto"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <p className="mt-8 flex flex-wrap justify-center gap-2">
                  <span className="rounded-full bg-primary-50 px-4 py-1.5 text-sm font-medium text-primary-700">{w.eyebrow}</span>
                  {b.location && <span className="rounded-full bg-primary-50 px-4 py-1.5 text-sm font-medium text-primary-700">{b.location}</span>}
                </p>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
