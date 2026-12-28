// label: Each service a full-width row on a dark band: the name large on one side, the description and price on the other, thin rules between
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-secondary-900 py-20 text-white md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid gap-6 md:grid-cols-12 md:items-end md:gap-10">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl md:col-span-6 lg:col-span-5 lg:text-4xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="max-w-prose text-base leading-relaxed text-white/90 sm:text-lg md:col-span-6 lg:col-start-7 text-pretty">{w.services_lead}</p>}
            </div>
            <Services layout="list" className="mt-12 flex flex-col border-b border-primary-300/40 md:mt-16">
              {s => (
                <article className="grid gap-4 border-t border-primary-300/40 py-8 md:grid-cols-12 md:gap-10 md:py-12">
                  <h3 className="break-words font-display text-2xl font-light uppercase leading-tight tracking-[0.12em] sm:text-3xl md:col-span-5 lg:text-4xl text-balance">{s.title}</h3>
                  {(s.description || s.price) && (
                    <div className="md:col-span-7 md:pt-1 lg:col-span-6 lg:col-start-7">
                      {s.description && <p className="max-w-prose text-base leading-relaxed text-white/90 text-pretty">{s.description}</p>}
                      {s.price && <p className="mt-4 text-xs font-medium uppercase tabular-nums tracking-[0.24em] text-primary-300 first:mt-0">{s.price}</p>}
                    </div>
                  )}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
