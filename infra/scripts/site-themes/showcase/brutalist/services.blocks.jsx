// label: Services as blocks with hard shadows
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="border-b-4 border-secondary-900 bg-primary-50 py-12 text-secondary-900 md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <header className="max-w-3xl">
              <h2 className="font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.services_title}</h2>
              <p className="mt-5 border-s-4 border-secondary-900 ps-4 text-base md:text-lg text-pretty">{w.services_lead}</p>
            </header>
            <Services className="mt-10 flex flex-wrap gap-6 lg:gap-8">
              {s => (
                <div className="relative grow basis-full pb-2 pe-2 sm:basis-[calc(50%-1.5rem)] lg:basis-[calc(33.333%-2rem)]">
                  <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                  <article className="relative flex h-full flex-col border-2 border-secondary-900 bg-white">
                    <div className="flex items-start justify-between gap-3 border-b-2 border-secondary-900 bg-primary-500 p-4 text-secondary-900">
                      <h3 className="min-w-0 break-words font-display text-xl font-bold uppercase leading-tight sm:text-2xl text-balance">{s.title}</h3>
                      <Icon name="arrow-up-right" size="md" className="shrink-0" />
                    </div>
                    {(s.description || s.price) && (
                      <div className="flex flex-1 flex-col gap-3 p-4">
                        {s.description && <p className="text-base text-pretty">{s.description}</p>}
                        {s.price && (
                          <p className="mt-auto pt-3">
                            <span className="inline-block border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-base font-bold uppercase">{s.price}</span>
                          </p>
                        )}
                      </div>
                    )}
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
