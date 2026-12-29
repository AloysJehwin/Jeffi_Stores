// label: Services on white rounded cards with gentle shadows, each picture inset with soft corners and the price in a pastel pill; one to a row on a phone, up to three wide
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <Services className="mt-10 flex flex-wrap gap-5 md:mt-14 md:gap-6">
              {s => (
                <article className={s.image ? "flex min-w-0 grow basis-full flex-col rounded-3xl bg-white p-3 shadow-md shadow-primary-900/5 ring-1 ring-primary-100 transition-shadow hover:shadow-lg sm:flex-row" : "flex min-w-0 grow basis-full flex-col rounded-3xl bg-white p-3 shadow-md shadow-primary-900/5 ring-1 ring-primary-100 transition-shadow hover:shadow-lg sm:basis-[16rem] lg:basis-[18rem]"}>
                  {s.image && (
                    <div className="relative h-52 overflow-hidden rounded-2xl bg-primary-50 sm:h-auto sm:min-h-[15rem] sm:w-1/2 sm:shrink-0 lg:w-[45%]">
                      <div className="absolute inset-0">
                        <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 640px) 45vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  )}
                  <div className={s.image ? "flex min-w-0 flex-1 flex-col justify-center px-3 pb-3 pt-4 sm:px-7 sm:py-6" : "flex flex-1 flex-col px-3 pb-3 pt-4"}>
                    <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{s.title}</h3>
                    {s.description && <p className={s.image ? "mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty" : "mt-2 max-w-prose flex-1 text-base leading-relaxed text-secondary-900/90 text-pretty"}>{s.description}</p>}
                    {s.price && <p className="mt-4 self-start rounded-full bg-primary-50 px-4 py-1.5 text-sm font-semibold text-primary-700">{s.price}</p>}
                  </div>
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
