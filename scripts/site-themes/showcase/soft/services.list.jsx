// label: One white rounded panel on a pastel band holding the services as calm rows with soft dividers, the price in a pastel pill at the end of each
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-accent-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-4xl">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <div className="mt-10 rounded-[2rem] bg-white px-5 shadow-md shadow-primary-900/5 sm:px-8 md:mt-12 md:px-10">
              <Services layout="list" className="divide-y divide-primary-100">
                {s => (
                  <article className="flex flex-col gap-3 py-6 sm:flex-row sm:items-start sm:justify-between sm:gap-8 sm:py-7">
                    <div className="min-w-0">
                      <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{s.title}</h3>
                      {s.description && <p className="mt-1.5 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                    </div>
                    {s.price && <p className="shrink-0 self-start rounded-full bg-accent-50 px-4 py-1.5 text-sm font-semibold text-accent-700 sm:whitespace-nowrap">{s.price}</p>}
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
