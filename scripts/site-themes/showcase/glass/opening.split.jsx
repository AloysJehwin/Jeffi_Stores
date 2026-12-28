// label: Headline beside a framed photo
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="relative isolate overflow-hidden bg-gradient-to-br from-primary-50 via-surface to-accent-50 pb-16 pt-10 sm:pb-24 sm:pt-16">
              <div aria-hidden="true" className="absolute -end-24 -top-24 -z-10 h-96 w-96 rounded-full bg-accent-300/40 blur-3xl" />
              <div aria-hidden="true" className="absolute -bottom-24 -start-24 -z-10 h-96 w-96 rounded-full bg-primary-300/40 blur-3xl" />
              <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-14">
                <div className="lg:col-span-6">
                  <Reveal effect="fade-up">
                    <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-primary-700 shadow-md shadow-primary-900/5 backdrop-blur-xl text-pretty">
                      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-500" />
                      {w.eyebrow}
                    </p>
                    <h1 className="mt-6 break-words font-display text-4xl font-bold leading-[1.05] tracking-tight text-secondary-900 sm:text-5xl lg:text-6xl text-balance">
                      {w.headline}
                    </h1>
                    <p className="mt-6 max-w-xl text-lg leading-relaxed text-secondary-700 text-pretty">{w.lead}</p>
                    <div className="mt-9 flex flex-wrap gap-3">
                      <Link
                        href={w.reach.href}
                        target={w.reach.target}
                        className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full bg-primary-700 px-7 text-base font-semibold text-white shadow-lg shadow-primary-900/20 transition hover:bg-primary-800 sm:grow-0 whitespace-nowrap"
                      >
                        <Icon name={w.reach.icon} size="sm" />
                        {w.cta}
                      </Link>
                      <Link
                        href="#services"
                        className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full border border-white/80 bg-white/70 px-7 text-base font-semibold text-secondary-900 backdrop-blur-xl transition hover:bg-white sm:grow-0 whitespace-nowrap"
                      >
                        {w.cta2}
                        <Icon name="arrow-right" size="sm" className="text-primary-700" />
                      </Link>
                    </div>
                  </Reveal>
                </div>
                <div className="lg:col-span-6">
                  <Reveal effect="fade" delay={0.1}>
                    <div className="relative mx-auto max-w-md lg:max-w-none">
                      <div aria-hidden="true" className="absolute -inset-3 rounded-[2.75rem] border border-white/60 bg-white/20 backdrop-blur-sm sm:-inset-4" />
                      <div className="relative overflow-hidden rounded-[2.25rem] border border-white/70 shadow-2xl shadow-primary-900/20">
                        <BusinessPicture index={0} aspect="4:5" priority sizes="(min-width: 1024px) 45vw, 90vw" />
                      </div>
                      <p className="absolute -bottom-5 start-5 inline-flex max-w-[80%] items-center gap-2 rounded-2xl border border-white/70 bg-white/80 px-4 py-3 text-sm font-semibold text-secondary-900 shadow-lg shadow-primary-900/10 backdrop-blur-xl">
                        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 font-display text-xs font-bold text-white">
                          {b.initial}
                        </span>
                        <span className="truncate">{b.name}</span>
                      </p>
                    </div>
                  </Reveal>
                </div>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
