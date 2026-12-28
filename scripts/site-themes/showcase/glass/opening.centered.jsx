// label: Headline in the middle among floating glass
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="relative isolate overflow-hidden bg-gradient-to-br from-primary-100 via-surface to-accent-100 px-5 pb-20 pt-20 sm:px-8 sm:pb-28 sm:pt-28 lg:pb-36 lg:pt-36">
          <div aria-hidden="true" className="absolute -start-24 -top-24 -z-10 h-80 w-80 rounded-full bg-primary-300/50 blur-3xl md:h-[30rem] md:w-[30rem]" />
          <div aria-hidden="true" className="absolute -bottom-24 -end-20 -z-10 h-80 w-80 rounded-full bg-accent-300/50 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute start-[8%] top-[18%] -z-10 hidden h-24 w-24 rounded-3xl border border-white/70 bg-white/40 shadow-xl shadow-primary-900/10 backdrop-blur-xl md:block" />
          <div aria-hidden="true" className="absolute bottom-[14%] end-[10%] -z-10 hidden h-32 w-32 rounded-full border border-white/70 bg-gradient-to-br from-primary-200/70 to-accent-200/70 shadow-xl shadow-primary-900/10 backdrop-blur-xl md:block" />
          <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
            <Reveal effect="fade-up">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-primary-700 shadow-md shadow-primary-900/5 backdrop-blur-xl text-pretty">
                <Icon name="sparkles" size="xs" className="text-accent-700" />
                {w.eyebrow}
              </p>
              <h1 className="mt-6 break-words font-display text-4xl font-bold leading-[1.04] tracking-tight text-secondary-900 sm:text-6xl lg:text-7xl text-balance">
                {w.headline}
              </h1>
              <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-secondary-700 md:text-xl text-pretty">{w.lead}</p>
            </Reveal>
            <Reveal effect="fade-up" delay={0.1}>
              <div className="mt-10 flex w-full flex-wrap justify-center gap-3 rounded-full sm:w-auto">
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
                  className="inline-flex min-h-12 grow basis-[10rem] items-center justify-center gap-2 rounded-full border border-white/80 bg-white/70 px-7 text-base font-semibold text-secondary-900 shadow-lg shadow-primary-900/10 backdrop-blur-xl transition hover:bg-white sm:grow-0 whitespace-nowrap"
                >
                  {w.cta2}
                  <Icon name="arrow-right" size="sm" className="text-primary-700" />
                </Link>
              </div>
            </Reveal>
          </div>
        </section>
      )}
    </Words>
  )
}
