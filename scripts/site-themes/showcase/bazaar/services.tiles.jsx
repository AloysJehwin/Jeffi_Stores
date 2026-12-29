// label: Compact outlined tiles, two to a row on a phone and three wide, each with its picture and the price on a bright badge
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
            <Services className="mt-8 flex flex-wrap gap-3 md:gap-4">
              {s => (
                <article className={s.image ? "flex min-w-0 grow basis-full overflow-hidden rounded-lg border border-secondary-900/15 bg-surface md:basis-[24rem] lg:basis-[40rem]" : "flex min-w-0 grow basis-[9rem] flex-col overflow-hidden rounded-lg border border-secondary-900/15 bg-surface md:basis-[12rem] lg:basis-[20rem]"}>
                  {s.image && (
                    <div className="relative min-h-[8rem] w-2/5 shrink-0 bg-primary-50 sm:w-1/3">
                      <div className="absolute inset-0">
                        <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 15vw, 40vw" className="h-full w-full object-cover" />
                      </div>
                      {s.price && <p className="absolute end-2 top-2 rounded-md bg-accent-400 px-2 py-0.5 text-sm font-extrabold text-secondary-900">{s.price}</p>}
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-3 sm:p-4">
                    {!s.image && s.price && <p className="mb-2 self-start rounded-md bg-accent-400 px-2 py-0.5 text-sm font-extrabold text-secondary-900">{s.price}</p>}
                    <h3 className="break-words font-display text-base font-bold leading-snug sm:text-lg text-balance">{s.title}</h3>
                    {s.description && <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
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
