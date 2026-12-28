// label: Services as a list in one glass panel
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="relative isolate overflow-hidden bg-gradient-to-b from-surface via-primary-50 to-surface py-16 md:py-28">
          <div aria-hidden="true" className="absolute -start-24 top-1/4 -z-10 h-80 w-80 rounded-full bg-primary-300/40 blur-3xl" />
          <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-14">
            <Reveal effect="fade-up" className="lg:col-span-4">
              <header className="lg:sticky lg:top-28">
                <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-primary-700 shadow-md shadow-primary-900/5 backdrop-blur-xl text-pretty">
                  <Icon name="layers" size="xs" className="text-accent-700" />
                  {w.label.services}
                </p>
                <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl text-balance">{w.services_title}</h2>
                <p className="mt-4 text-base leading-relaxed text-secondary-700 text-pretty">{w.services_lead}</p>
              </header>
            </Reveal>
            <div className="lg:col-span-8">
              <Services className="flex flex-col divide-y divide-primary-100 rounded-3xl border border-white/70 bg-white/60 px-5 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:px-8">
                {s => (
                  <article className="flex gap-4 py-6 sm:gap-6 sm:py-7">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xs font-semibold tabular-nums text-primary-700">{s.number}</span>
                    <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
                      <div className="min-w-0">
                        <h3 className="break-words font-display text-lg font-semibold tracking-tight text-secondary-900 md:text-xl text-balance">{s.title}</h3>
                        {s.description && <p className="mt-1.5 text-base leading-relaxed text-secondary-700 text-pretty">{s.description}</p>}
                      </div>
                      {s.price && <p className="shrink-0 self-start rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-primary-700 ring-1 ring-primary-100 text-pretty">{s.price}</p>}
                    </div>
                  </article>
                )}
              </Services>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
