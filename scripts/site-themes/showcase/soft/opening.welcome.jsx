// label: A welcome on a pastel band: the logo, or else the initial, in a large white circle, the headline centred under it with the lead, the actions and the maker's line
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-primary-50 px-5 pb-16 pt-12 text-center text-secondary-900 sm:px-8 md:pb-24 md:pt-16">
              <div className="mx-auto max-w-3xl">
                <Reveal effect="fade-up">
                  <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-full bg-white ring-8 ring-primary-100 sm:h-32 sm:w-32">
                    {b.logo ? (
                      <span className="flex h-16 w-16 items-center justify-center overflow-hidden sm:h-20 sm:w-20">
                        <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="80px" priority className="h-full w-full" />
                      </span>
                    ) : (
                      <span aria-hidden="true" className="font-display text-5xl font-semibold text-primary-700 sm:text-6xl">{b.initial}</span>
                    )}
                  </div>
                  <h1 className="mt-9 break-words font-display text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.headline}</h1>
                </Reveal>
                <p className="mx-auto mt-6 max-w-prose text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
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
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-semibold text-primary-700 shadow-md shadow-primary-900/5 transition-shadow hover:shadow-lg sm:grow-0 sm:basis-auto"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <p className="mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-base text-secondary-900/90">
                  <span>{w.eyebrow}</span>
                  {b.location && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary-200" />}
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
