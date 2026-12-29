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
                <h2 className="font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.services_title}</h2>
              </div>
              <p className="border-s-4 border-secondary-900 ps-4 text-base md:col-span-4 md:text-lg text-pretty">{w.services_lead}</p>
            </header>
            <Services className="flex flex-col">
              {s => (
                <article className="grid grid-cols-1 gap-y-3 border-b-2 border-secondary-900 py-6 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-x-8 md:py-8">
                  <div className="min-w-0">
                    <h3 className="break-words font-display text-2xl font-bold uppercase leading-tight sm:text-3xl text-balance">{s.title}</h3>
                    {s.description && <p className="mt-2 max-w-2xl text-base text-pretty">{s.description}</p>}
                  </div>
                  {s.price && <p className="self-start justify-self-start border-2 border-secondary-900 bg-white px-3 py-1 font-mono text-base font-bold uppercase sm:justify-self-end">{s.price}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
