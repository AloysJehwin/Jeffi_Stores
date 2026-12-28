// label: Services as a heavy ruled table
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="border-b-4 border-secondary-900 bg-primary-50 py-12 text-secondary-900 md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <header className="grid grid-cols-1 gap-6 border-b-4 border-secondary-900 pb-8 md:grid-cols-12 md:items-end md:gap-8">
              <div className="md:col-span-8">
                <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-pretty">
                  <Icon name="layers" size="sm" />
                  {w.label.services}
                </p>
                <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.services_title}</h2>
              </div>
              <p className="border-s-4 border-secondary-900 ps-4 text-base md:col-span-4 md:text-lg text-pretty">{w.services_lead}</p>
            </header>
            <Services className="flex flex-col">
              {s => (
                <article className="group grid grid-cols-[3.5rem_1fr] gap-x-4 gap-y-2 border-b-2 border-secondary-900 py-6 sm:grid-cols-[5rem_1fr_auto] sm:items-baseline sm:gap-x-6 md:py-8">
                  <span className="font-display text-3xl font-bold leading-none text-primary-600 sm:text-4xl">{s.number}</span>
                  <div className="min-w-0">
                    <h3 className="break-words font-display text-xl font-bold uppercase leading-tight sm:text-2xl text-balance">{s.title}</h3>
                    {s.description && <p className="mt-2 max-w-2xl text-base text-pretty">{s.description}</p>}
                  </div>
                  {s.price && <p className="col-start-2 self-start justify-self-start border-2 border-secondary-900 bg-white px-3 py-1 font-mono text-base font-bold uppercase sm:col-start-3">{s.price}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
