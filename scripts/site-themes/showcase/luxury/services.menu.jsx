// label: Services as a centred menu on a dark band: each name runs on a dotted leader to its price, the description in small type beneath
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-secondary-900 py-20 text-white md:py-28">
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <div className="text-center">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.services_title}</h2>
              <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-300" />
              {w.services_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-white/90 sm:text-lg text-pretty">{w.services_lead}</p>}
            </div>
            <Services layout="list" className="mx-auto mt-14 flex max-w-2xl flex-col gap-9 sm:mt-16 sm:gap-10">
              {s => (
                <article>
                  <div className="flex items-baseline gap-3">
                    <h3 className="min-w-0 break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{s.title}</h3>
                    {s.price && <span aria-hidden="true" className="min-w-6 flex-1 border-b border-dotted border-primary-300/50" />}
                    {s.price && <p className="shrink-0 whitespace-nowrap font-display text-lg tabular-nums text-primary-300 sm:text-xl">{s.price}</p>}
                  </div>
                  {s.description && <p className="mt-2 max-w-prose text-sm leading-relaxed text-white/90 text-pretty">{s.description}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
