// label: A stack: the picture across the whole width, a loud band laid over its lower edge carrying the headline, the lead, the two actions and the tagline and place as stickers; without a picture the band alone
// needs: photo
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-accent-400 text-secondary-900">
              <BusinessPicture index={0}>
                {p => (
                  <div>
                    {p.image && (
                      <div className="relative aspect-[16/9] lg:aspect-[21/9]">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="100vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
                    <div className={p.image ? "relative mx-auto -mt-14 max-w-6xl px-3 sm:-mt-24 sm:px-8 lg:-mt-32" : "mx-auto max-w-6xl sm:px-8"}>
                      <div className="bg-accent-400 px-5 pb-12 pt-8 sm:px-10 sm:pb-16 sm:pt-10 lg:px-14">
                        <Reveal effect="fade-up">
                          <h1 className="break-words font-display text-4xl/[0.92] font-normal uppercase tracking-tight sm:text-7xl/[0.88] xl:text-8xl/[0.86] text-balance">{w.headline}</h1>
                        </Reveal>
                        <div className="mt-8 flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
                          <p className="max-w-prose text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
                          <div className="flex flex-wrap gap-3 lg:shrink-0">
                            <Link
                              href={w.reach.href}
                              target={w.reach.target}
                              className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-secondary-900 px-6 py-2 text-center font-display text-xl/[1] font-normal uppercase text-white transition-colors hover:bg-primary-700 sm:grow-0 sm:basis-auto sm:whitespace-nowrap"
                            >
                              <Icon name={w.reach.icon} size="sm" />
                              {w.cta}
                            </Link>
                            <Link
                              href="#services"
                              className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-primary-700 px-6 py-2 text-center font-display text-xl/[1] font-normal uppercase text-white transition-colors hover:bg-secondary-900 sm:grow-0 sm:basis-auto sm:whitespace-nowrap"
                            >
                              {w.cta2}
                              <Icon name="arrow-right" size="sm" className="rtl:-scale-x-100" />
                            </Link>
                          </div>
                        </div>
                        <p className="mt-8 flex flex-wrap gap-2">
                          <span className="bg-secondary-900 px-3 py-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-accent-400">{w.eyebrow}</span>
                          {b.location && (
                            <span className="inline-flex items-center gap-1.5 bg-primary-700 px-3 py-2 font-display text-lg/[1] font-normal uppercase tracking-wide text-white">
                              <Icon name="map-pin" size="xs" />
                              {b.location}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </BusinessPicture>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
