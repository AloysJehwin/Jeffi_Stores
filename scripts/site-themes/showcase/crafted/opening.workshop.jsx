// label: A warm split: the headline and the two actions beside a tall picture with softly cut corners, the maker's line under a stitched rule
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-accent-50 text-secondary-900">
              <BusinessPicture index={0}>
                {p => (
                  <div className={p.image ? "mx-auto grid max-w-6xl items-center gap-10 px-5 pb-14 pt-8 sm:px-8 md:grid-cols-12 md:gap-12 md:pb-20 md:pt-14" : "mx-auto max-w-4xl px-5 pb-14 pt-10 sm:px-8 md:pb-20 md:pt-16"}>
                    <div className={p.image ? "md:col-span-6" : "max-w-3xl"}>
                      <Reveal effect="fade-up">
                        <h1 className="break-words font-display text-5xl font-medium leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl text-balance">{w.headline}</h1>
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
                          className="inline-flex min-h-12 grow basis-[11rem] items-center justify-center gap-2 rounded-lg border-2 border-primary-700 px-6 text-base font-semibold text-primary-700 transition-colors hover:bg-primary-700 hover:text-white sm:grow-0 sm:basis-auto"
                        >
                          {w.cta2}
                        </Link>
                      </div>
                      <p className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-primary-700/40 pt-5 font-display text-lg italic text-secondary-900/90">
                        <span>{w.eyebrow}</span>
                        {b.location && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary-700" />}
                        {b.location && <span>{b.location}</span>}
                      </p>
                    </div>
                    {p.image && (
                      <div className="md:col-span-6">
                        <div className="relative aspect-[4/3] overflow-hidden rounded-xl rounded-ss-[4rem] rounded-ee-[4rem] bg-primary-50 shadow-xl shadow-secondary-900/10 sm:aspect-[5/4] md:aspect-[4/5]">
                          <div className="absolute inset-0">
                            <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 50vw, 100vw" priority className="h-full w-full object-cover" />
                          </div>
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
