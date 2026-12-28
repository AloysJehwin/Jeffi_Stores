// label: Services as an index between hairline rules beside a held heading, the price set at the end of the line
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface py-16 text-secondary-900 md:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-4">
              <div className="lg:sticky lg:top-10">
                <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.services_title}</h2>
                {w.services_lead && <p className="mt-5 max-w-prose text-base leading-relaxed text-secondary-900/90 md:text-lg text-pretty">{w.services_lead}</p>}
              </div>
            </div>
            <Services layout="list" className="border-t border-secondary-900 lg:col-span-8">
              {s => (
                <article className="border-b border-border-default py-6 md:py-7">
                  <div className="flex items-baseline gap-4">
                    <h3 className="min-w-0 break-words font-display text-xl font-semibold leading-snug sm:text-2xl text-balance">{s.title}</h3>
                    {s.price && <span aria-hidden="true" className="hidden min-w-8 flex-1 border-b border-dotted border-secondary-900/40 sm:block" />}
                    {s.price && <p className="ms-auto shrink-0 text-base font-semibold tabular-nums text-primary-700 sm:ms-0">{s.price}</p>}
                  </div>
                  {s.description && <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
