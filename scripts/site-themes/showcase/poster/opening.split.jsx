// label: A split: half picture, half loud colour block carrying the headline, the lead, the two actions and the tagline and place as stickers; on a phone the block first, then the picture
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
                  <div className="flex flex-col lg:min-h-[38rem] lg:flex-row">
                    <div className={p.image ? "flex flex-col justify-center border-b-8 border-secondary-900 px-5 py-10 sm:px-8 sm:py-14 lg:w-1/2 lg:border-b-0 lg:border-s-8 lg:px-12 xl:px-16" : "mx-auto w-full max-w-7xl px-5 py-12 sm:px-8 sm:py-16 lg:py-24"}>
                      <Reveal effect="fade-up">
                        <h1 className="break-words font-display text-4xl/[0.92] font-normal uppercase tracking-tight sm:text-7xl/[0.88] lg:text-6xl/[0.9] xl:text-7xl/[0.88] text-balance">{w.headline}</h1>
                      </Reveal>
                      <p className="mt-6 max-w-prose text-lg leading-relaxed text-secondary-900/90 sm:text-xl text-pretty">{w.lead}</p>
                      <div className="mt-8 flex flex-wrap gap-3">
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
                    {p.image && (
                      <div className="relative aspect-[16/9] lg:order-first lg:aspect-auto lg:w-1/2">
                        <div className="absolute inset-0">
                          <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 1024px) 50vw, 100vw" priority className="h-full w-full object-cover" />
                        </div>
                      </div>
                    )}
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
