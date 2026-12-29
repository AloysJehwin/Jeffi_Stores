// label: A printed rate card: one outlined panel ruled into cells, each service with its short description and the price on a tinted chip, two to a row on wide screens
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <div className="mt-8 overflow-hidden rounded-lg border border-secondary-900/15">
              <Services className="grid gap-px bg-secondary-900/15 md:grid-cols-2">
                {s => (
                  <article className="flex items-start justify-between gap-4 bg-surface px-4 py-4 sm:px-5 md:last:odd:col-span-2">
                    <div className="min-w-0">
                      <h3 className="break-words font-display text-lg font-bold leading-snug text-balance">{s.title}</h3>
                      {s.description && <p className="mt-1 line-clamp-2 max-w-prose text-sm leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                    </div>
                    {s.price && <p className="shrink-0 whitespace-nowrap rounded-md bg-primary-50 px-2.5 py-1 text-base font-extrabold text-primary-700">{s.price}</p>}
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
