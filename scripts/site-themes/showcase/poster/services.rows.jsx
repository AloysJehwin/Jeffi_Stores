// label: Services as big rows of capitals between thick rules, each price in a loud block at the end of its row; on a phone the price drops under the name
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <header className="max-w-4xl">
              <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-primary-700 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </header>
            <Services layout="list" className="mt-10 border-t-8 border-secondary-900 md:mt-14">
              {s => (
                <article className="flex flex-col gap-4 border-b-4 border-secondary-900 py-6 sm:flex-row sm:items-center sm:gap-10 sm:py-8">
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-display text-3xl/[0.95] font-normal uppercase tracking-tight sm:text-4xl/[0.92] lg:text-5xl/[0.9] text-balance">{s.title}</h3>
                    {s.description && <p className="mt-3 max-w-prose break-words leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                  </div>
                  {s.price && <p className="shrink-0 self-start break-words bg-accent-400 px-4 py-3 font-display text-2xl/[1] font-normal uppercase tracking-tight text-secondary-900 sm:max-w-[40%] sm:self-center sm:text-3xl/[1]">{s.price}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
