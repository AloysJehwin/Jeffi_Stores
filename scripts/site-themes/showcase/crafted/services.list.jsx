// label: Services written on one paper price board, each name and price joined by a dotted line, the board in two columns when the list is long
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-accent-100 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-5xl">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <div className="mt-10 rounded-3xl rounded-ss-[3rem] rounded-ee-[3rem] bg-surface px-6 py-4 shadow-md shadow-secondary-900/5 sm:px-10 sm:py-6 md:mt-14">
              <Services layout="list" className="gap-x-12 md:has-[>:nth-child(4)]:columns-2">
                {s => (
                  <article className="break-inside-avoid border-b border-dashed border-primary-700/30 py-5">
                    <div className="flex items-baseline gap-3">
                      <h3 className="min-w-0 break-words font-display text-xl font-semibold leading-snug text-balance">{s.title}</h3>
                      {s.price && <span aria-hidden="true" className="min-w-6 flex-1 border-b-2 border-dotted border-secondary-900/30" />}
                      {s.price && <p className="ms-auto shrink-0 font-display text-lg italic text-primary-700">{s.price}</p>}
                    </div>
                    {s.description && <p className="mt-1.5 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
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
