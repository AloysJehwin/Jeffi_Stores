// label: Services as glass cards
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="relative isolate overflow-hidden bg-surface py-16 md:py-28">
          <div aria-hidden="true" className="absolute -end-24 top-0 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute -start-24 bottom-10 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl md:h-[26rem] md:w-[26rem]" />
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="max-w-2xl">
              <h2 className="font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.services_title}</h2>
              <p className="mt-4 text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.services_lead}</p>
            </header>
            <Services className="mt-10 flex flex-wrap gap-4 md:mt-14 md:gap-6">
              {s => (
                <article className="flex min-w-0 grow basis-full flex-col rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-primary-900/20 sm:basis-[45%] lg:basis-[30%]">
                  <div className="flex items-start gap-4">
                    {s.image && (
                      <span className="block w-16 shrink-0 overflow-hidden rounded-2xl">
                        <Image src={s.image} alt={s.title} aspect="1:1" fit="cover" sizes="64px" />
                      </span>
                    )}
                    <h3 className="min-w-0 break-words pt-1.5 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{s.title}</h3>
                  </div>
                  {s.description && <p className="mt-4 flex-1 text-base leading-relaxed text-secondary-700 text-pretty">{s.description}</p>}
                  {s.price && (
                    <p className="mt-5 inline-flex self-start rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-primary-700 shadow-sm ring-1 ring-primary-100 text-pretty">{s.price}</p>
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
