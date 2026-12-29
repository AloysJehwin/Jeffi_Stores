// label: A warm dark band with the maker's mark in a stitched round stamp, the headline centred under it and the maker's line below the actions
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-secondary-900 px-5 pb-16 pt-12 text-center text-white sm:px-8 md:pb-24 md:pt-20">
              <div className="mx-auto max-w-4xl">
                <Reveal effect="fade-up">
                  <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-full border-2 border-dashed border-white/60 p-2 sm:h-32 sm:w-32">
                    {b.logo ? (
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white p-4">
                        <Image src={b.logo} alt={b.name} aspect="1:1" fit="contain" sizes="128px" priority className="h-full w-full" />
                      </span>
                    ) : (
                      <span aria-hidden="true" className="flex h-full w-full items-center justify-center rounded-full bg-primary-700 font-display text-5xl font-medium text-white sm:text-6xl">{b.initial}</span>
                    )}
                  </div>
                  <h1 className="mt-8 break-words font-display text-5xl font-medium leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
                </Reveal>
                <p className="mx-auto mt-6 max-w-prose text-lg leading-relaxed text-white/90 sm:text-xl text-pretty">{w.lead}</p>
                <div className="mt-9 flex flex-wrap justify-center gap-3">
                  <Link
                    href={w.reach.href}
                    target={w.reach.target}
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg bg-white px-6 text-base font-semibold text-secondary-900 transition-colors hover:bg-primary-50 sm:grow-0 sm:basis-auto"
                  >
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                  <Link
                    href="#services"
                    className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg border-2 border-white/70 px-6 text-base font-semibold text-white transition-colors hover:bg-white hover:text-secondary-900 sm:grow-0 sm:basis-auto"
                  >
                    {w.cta2}
                  </Link>
                </div>
                <p className="mx-auto mt-10 flex max-w-xl flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-dashed border-white/30 pt-5 font-display text-lg italic text-white/90">
                  <span>{w.eyebrow}</span>
                  {b.location && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-white/70" />}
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
