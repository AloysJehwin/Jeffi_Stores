// label: Services as blocks with hard shadows
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="border-b-4 border-secondary-900 bg-primary-50 py-12 text-secondary-900 md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal effect="fade-up">
              <header className="max-w-3xl">
                <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-pretty">
                  <Icon name="layers" size="sm" />
                  {w.label.services}
                </p>
                <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.services_title}</h2>
                <p className="mt-5 border-s-4 border-secondary-900 ps-4 text-base md:text-lg text-pretty">{w.services_lead}</p>
              </header>
            </Reveal>
            <Services className="mt-10 flex flex-wrap gap-6 lg:gap-8">
              {s => (
                <div className="relative grow basis-full pb-2 pe-2 sm:basis-[calc(50%-1.5rem)] lg:basis-[calc(33.333%-2rem)]">
                  <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                  <article className="relative flex h-full flex-col border-2 border-secondary-900 bg-white">
                    <div className="flex items-start justify-between gap-3 border-b-2 border-secondary-900 p-4">
                      <span className="font-display text-4xl font-bold leading-none text-primary-600 sm:text-5xl">{s.number}</span>
                      <Icon name="arrow-up-right" size="md" />
                    </div>
                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <h3 className="break-words font-display text-xl font-bold uppercase leading-tight text-balance">{s.title}</h3>
                      {s.description && <p className="text-base text-pretty">{s.description}</p>}
                      {s.price && (
                        <p className="mt-auto pt-3">
                          <span className="inline-block border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-base font-bold uppercase">{s.price}</span>
                        </p>
                      )}
                    </div>
                  </article>
                </div>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
