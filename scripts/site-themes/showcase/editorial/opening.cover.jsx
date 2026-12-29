// label: A magazine cover: the headline large over a full-width picture with a byline under it, the lead as a standfirst on a dark band
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-secondary-900 text-white">
              <BusinessPicture index={0}>
                {p => (
                  <div className={p.image ? "relative isolate flex min-h-[24rem] flex-col justify-end overflow-hidden sm:min-h-[34rem] lg:min-h-[42rem]" : "relative isolate flex flex-col justify-end overflow-hidden"}>
                    {p.image && (
                      <div className="absolute inset-0 -z-10">
                        <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="100vw" priority className="h-full w-full object-cover" />
                        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-secondary-900 via-secondary-900/60 to-secondary-900/10" />
                      </div>
                    )}
                    <div className="mx-auto w-full max-w-7xl px-5 pb-8 pt-24 sm:px-8 sm:pb-10 lg:pb-14 lg:pt-36">
                      <Reveal effect="fade-up">
                        <h1 className="max-w-5xl break-words font-display text-5xl font-normal leading-[1.02] tracking-tight text-white sm:text-6xl md:text-7xl lg:text-8xl text-balance">{w.headline}</h1>
                        <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold uppercase tracking-[0.2em] text-white/90">
                          <span>{w.eyebrow}</span>
                          {b.location && <span aria-hidden="true" className="h-px w-8 bg-white/60" />}
                          {b.location && <span>{b.location}</span>}
                        </p>
                      </Reveal>
                    </div>
                  </div>
                )}
              </BusinessPicture>
              <div className="mx-auto max-w-7xl px-5 pb-12 sm:px-8 lg:pb-16">
                <div className="flex flex-col gap-7 border-t border-white/40 pt-6 lg:flex-row lg:items-end lg:justify-between lg:gap-16 lg:pt-8">
                  <p className="max-w-prose font-display text-xl leading-snug text-white/90 sm:text-2xl text-pretty">{w.lead}</p>
                  <div className="flex flex-wrap gap-3 lg:shrink-0">
                    <Link
                      href={w.reach.href}
                      target={w.reach.target}
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 bg-white px-7 text-base font-semibold text-secondary-900 transition-colors hover:bg-primary-50 sm:grow-0 sm:basis-auto whitespace-nowrap"
                    >
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link
                      href="#services"
                      className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 border border-white/60 px-7 text-base font-semibold text-white transition-colors hover:bg-white hover:text-secondary-900 sm:grow-0 sm:basis-auto whitespace-nowrap"
                    >
                      {w.cta2}
                      <Icon name="arrow-right" size="sm" className="rtl:-scale-x-100" />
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
