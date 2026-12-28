// label: Each service a full-width row on a strong colour band: the name large and bold, the description beside it and the price on a bright badge at the end
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-primary-700 px-4 py-12 text-white sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.services_lead}</p>}
            </div>
            <Services layout="list" className="mt-8 border-t border-white/25">
              {s => (
                <article className="grid gap-3 border-b border-white/25 py-5 md:grid-cols-12 md:items-center md:gap-6">
                  <h3 className="break-words font-display text-2xl font-extrabold leading-tight md:col-span-4 text-balance">{s.title}</h3>
                  {s.description && <p className="max-w-prose text-base leading-relaxed text-white/90 md:col-span-6 text-pretty">{s.description}</p>}
                  {s.price && <p className="justify-self-start whitespace-nowrap rounded-md bg-accent-400 px-3 py-1 text-base font-extrabold text-secondary-900 md:col-span-2 md:col-start-11 md:justify-self-end">{s.price}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
