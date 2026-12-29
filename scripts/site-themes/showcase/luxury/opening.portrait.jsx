// label: A tall portrait picture beside the headline centred in light capitals on a dark band; on a phone the picture comes first, full width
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
                  <div className={p.image ? "mx-auto max-w-7xl md:grid md:grid-cols-12 md:items-center md:gap-10 md:px-8 md:py-16 lg:gap-12 lg:py-24" : "mx-auto max-w-4xl"}>
                    {p.image && (
                      <div className="md:col-span-5">
                        <Image src={p.image} alt={p.alt} aspect="4:5" sizes="(min-width: 768px) 40vw, 100vw" priority className="max-h-[30svh] w-full md:max-h-none md:aspect-[3/4]" />
                      </div>
                    )}
                    <div className={p.image ? "px-5 pb-16 pt-10 text-center sm:px-8 sm:pt-14 md:col-span-7 md:px-0 md:py-0 lg:col-span-6 lg:col-start-7" : "px-5 py-20 text-center sm:px-8 sm:py-28 lg:py-36"}>
                      <Reveal effect="fade-up">
                        <h1 className="mx-auto max-w-3xl break-words font-display text-3xl font-light uppercase leading-[1.15] tracking-[0.12em] sm:text-4xl xl:text-5xl text-balance">{w.headline}</h1>
                        <span aria-hidden="true" className="mx-auto mt-8 block h-px w-12 bg-primary-300" />
                        <p className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium uppercase tracking-[0.24em] text-primary-300">
                          <span>{w.eyebrow}</span>
                          {b.location && <span aria-hidden="true">·</span>}
                          {b.location && <span>{b.location}</span>}
                        </p>
                        <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-white/90 sm:text-lg text-pretty">{w.lead}</p>
                        <div className="mt-10 flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-8">
                          <Link
                            href={w.reach.href}
                            target={w.reach.target}
                            className="inline-flex min-h-12 max-w-full items-center justify-center gap-3 border border-primary-300 px-7 py-3 text-center text-xs font-medium uppercase tracking-[0.24em] text-primary-300 transition-colors hover:bg-primary-300 hover:text-secondary-900"
                          >
                            <Icon name={w.reach.icon} size="sm" />
                            {w.cta}
                          </Link>
                          <Link
                            href="#services"
                            className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 text-center text-xs font-medium uppercase tracking-[0.24em] text-white/90 underline decoration-primary-300/60 underline-offset-8 transition-colors hover:text-primary-300"
                          >
                            {w.cta2}
                            <Icon name="arrow-right" size="xs" className="rtl:-scale-x-100" />
                          </Link>
                        </div>
                      </Reveal>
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
