// label: A feature spread: a tall picture with its caption beside the headline; on a phone the headline first, then the picture edge to edge
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-surface text-secondary-900">
              <BusinessPicture index={0}>
                {p => (
                  <div className="mx-auto grid max-w-7xl gap-10 px-5 pb-12 pt-8 sm:px-8 sm:pt-12 lg:grid-cols-12 lg:gap-x-16 lg:pb-20 lg:pt-16">
                    <div className={p.image ? "lg:col-span-7 lg:self-center" : "lg:col-span-10"}>
                      <Reveal effect="fade-up">
                        <h1 className="break-words font-display text-5xl font-normal leading-[1.02] tracking-tight sm:text-6xl md:text-7xl xl:text-8xl text-balance">{w.headline}</h1>
                        <p className="mt-6 max-w-prose font-display text-xl leading-snug text-secondary-900/90 sm:text-2xl text-pretty">{w.lead}</p>
                      </Reveal>
                      <p className="mt-8 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-secondary-900 pt-4 text-xs font-semibold uppercase tracking-[0.18em]">
                        <span className="text-primary-700">{w.eyebrow}</span>
                        {b.location && <span className="text-secondary-900/90">{b.location}</span>}
                      </p>
                      <div className="mt-8 flex flex-wrap gap-3">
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
                    {p.image && (
                      <figure className="-mx-5 sm:mx-0 lg:order-first lg:col-span-5">
                        <div className="relative aspect-[4/5] overflow-hidden bg-primary-50 sm:aspect-[3/2] lg:aspect-[3/4]">
                          <div className="absolute inset-0">
                            <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 100vw" priority className="h-full w-full object-cover" />
                          </div>
                        </div>
                        {p.alt && (
                          <figcaption aria-hidden="true" className="mt-3 flex gap-3 px-5 text-sm italic leading-snug text-secondary-900/90 sm:px-0">
                            <span aria-hidden="true" className="mt-2.5 h-px w-6 shrink-0 bg-secondary-900" />
                            <span className="min-w-0 break-words">{p.alt}</span>
                          </figcaption>
                        )}
                      </figure>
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
