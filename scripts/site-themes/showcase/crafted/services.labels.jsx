// label: Services as hand-cut paper labels with a punched hole, the price on a small round tag, two to a row on wide screens
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-accent-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-5xl">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <Services className="mt-10 grid grid-cols-1 gap-5 md:mt-14 md:grid-cols-2 md:gap-6">
              {s => (
                <article className="relative flex flex-col rounded-2xl rounded-ss-[2rem] bg-surface px-6 pb-6 pt-7 shadow-md shadow-secondary-900/5 ring-1 ring-primary-700/10 sm:px-8 sm:pb-8 md:last:odd:col-span-2">
                  <span aria-hidden="true" className="absolute start-5 top-5 h-3 w-3 rounded-full bg-accent-50 ring-2 ring-primary-700/30" />
                  <div className="flex items-start justify-between gap-4 border-b border-dashed border-primary-700/30 pb-4 ps-6">
                    <h3 className="min-w-0 break-words font-display text-2xl font-semibold leading-snug text-balance">{s.title}</h3>
                    {s.price && <p className="shrink-0 whitespace-nowrap rounded-full bg-primary-50 px-3 py-1 text-sm font-semibold text-primary-700">{s.price}</p>}
                  </div>
                  {(s.description || s.image) && (
                    <div className="mt-4 flex flex-col gap-5 md:flex-row md:items-start">
                      {s.description && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty md:min-w-0 md:flex-1">{s.description}</p>}
                      {s.image && (
                        <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-primary-50 md:ms-auto md:aspect-square md:w-28 md:shrink-0 md:rounded-ee-[1.75rem] lg:w-32">
                          <div className="absolute inset-0">
                            <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 768px) 128px, 100vw" className="h-full w-full object-cover" />
                          </div>
                        </div>
                      )}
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
