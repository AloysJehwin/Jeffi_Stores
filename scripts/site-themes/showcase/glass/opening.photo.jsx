// label: Full photo with the headline over it
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="relative isolate overflow-hidden bg-surface px-3 pb-4 pt-3 sm:px-5">
          <BusinessPicture index={0}>
            {p => (
              <div className="relative isolate flex min-h-[36rem] flex-col justify-end overflow-hidden rounded-[2rem] sm:min-h-[40rem] sm:rounded-[2.5rem] lg:min-h-[46rem]">
                {p.image ? (
                  <div className="absolute inset-0 -z-10">
                    <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="100vw" priority className="h-full w-full object-cover" />
                    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-secondary-900/85 via-secondary-900/35 to-secondary-900/5" />
                  </div>
                ) : (
                  <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-br from-primary-800 via-secondary-900 to-accent-900">
                    <div className="absolute -start-20 -top-20 h-80 w-80 rounded-full bg-primary-500/40 blur-3xl" />
                    <div className="absolute -end-16 bottom-10 h-72 w-72 rounded-full bg-accent-500/40 blur-3xl" />
                  </div>
                )}
                <div className="mx-auto w-full max-w-6xl px-5 pb-10 pt-32 sm:px-8 sm:pb-14 lg:pb-20">
                  <Reveal effect="fade-up">
                    <p className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/15 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-white backdrop-blur-xl text-pretty">
                      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-400" />
                      {w.eyebrow}
                    </p>
                    <h1 className="mt-5 max-w-4xl break-words font-display text-4xl font-bold leading-[1.04] tracking-tight text-white sm:text-6xl lg:text-7xl text-balance">
                      {w.headline}
                    </h1>
                    <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/90 md:text-xl text-pretty">{w.lead}</p>
                  </Reveal>
                  <Reveal effect="fade-up" delay={0.1}>
                    <div className="mt-8 flex flex-wrap gap-3">
                      <Link
                        href={w.reach.href}
                        target={w.reach.target}
                        className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-semibold text-secondary-900 shadow-lg shadow-secondary-900/30 transition hover:bg-primary-50 sm:grow-0 whitespace-nowrap"
                      >
                        <Icon name={w.reach.icon} size="sm" className="text-primary-700" />
                        {w.cta}
                      </Link>
                      <Link
                        href="#services"
                        className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full border border-white/50 bg-white/15 px-7 text-base font-semibold text-white backdrop-blur-xl transition hover:bg-white/25 sm:grow-0 whitespace-nowrap"
                      >
                        {w.cta2}
                        <Icon name="arrow-right" size="sm" />
                      </Link>
                    </div>
                  </Reveal>
                </div>
              </div>
            )}
          </BusinessPicture>
        </section>
      )}
    </Words>
  )
}
