// label: The first service as a large white card with its picture beside the words, the others as compact white rows under it, two to a row on wide screens; one service alone stands as the feature
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-accent-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <Services className="mt-10 grid grid-cols-1 gap-4 md:mt-14 md:grid-cols-2 md:gap-5">
              {s => (
                <article className="group flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-md shadow-primary-900/5 sm:p-6 md:first:col-span-2 md:first:flex-row md:first:items-center md:first:gap-10 md:first:p-4 md:last:even:col-span-2">
                  {s.image && (
                    <div className="relative hidden h-56 shrink-0 overflow-hidden rounded-2xl bg-primary-50 group-first:block sm:h-72 md:h-auto md:min-h-[20rem] md:w-1/2 md:self-stretch">
                      <div className="absolute inset-0">
                        <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 768px) 50vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col md:group-first:py-6 md:group-first:pe-8">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <h3 className="min-w-0 break-words font-display text-xl font-semibold leading-snug group-first:text-2xl sm:group-first:text-3xl text-balance">{s.title}</h3>
                      {s.price && <p className="shrink-0 rounded-full bg-primary-50 px-4 py-1.5 text-sm font-semibold text-primary-700">{s.price}</p>}
                    </div>
                    {s.description && <p className="mt-2 line-clamp-3 max-w-prose text-base leading-relaxed text-secondary-900/90 group-first:mt-4 group-first:line-clamp-none group-first:text-lg text-pretty">{s.description}</p>}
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
