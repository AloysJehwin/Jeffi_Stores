// label: Services as rounded cards with a tinted top and the price on a tilted sticker
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-white px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-5xl">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.services_title}</h2>
              <p className="mx-auto mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.services_lead}</p>
            </div>
            <Services className="mt-12 grid grid-cols-1 gap-6 md:mt-16 md:grid-cols-2 md:gap-8">
              {s => (
                <article className="group flex flex-col overflow-hidden rounded-3xl bg-white shadow-lg shadow-primary-900/10 ring-1 ring-primary-900/5 md:last:odd:col-span-2">
                  <div className="flex items-start justify-between gap-4 bg-primary-100 px-6 pb-6 pt-7 group-even:bg-accent-100 sm:px-8">
                    <h3 className="min-w-0 font-display text-2xl font-bold leading-snug text-secondary-900 text-balance break-words">{s.title}</h3>
                    {s.price && (
                      <span className="shrink-0 rotate-3 whitespace-nowrap rounded-full bg-accent-400 px-3 py-1.5 text-sm font-bold text-secondary-900 shadow-md shadow-primary-900/10 group-even:-rotate-3 group-even:bg-white">{s.price}</span>
                    )}
                  </div>
                  {(s.description || s.image) && (
                    <div className="flex flex-1 flex-col gap-5 px-6 pb-7 pt-5 sm:px-8 md:flex-row md:items-start">
                      {s.description && <p className="max-w-prose text-base text-secondary-900/80 text-pretty md:min-w-0 md:flex-1">{s.description}</p>}
                      {s.image && (
                        <div className="relative mt-auto aspect-[16/9] overflow-hidden rounded-2xl md:ms-auto md:mt-0 md:aspect-square md:w-28 md:shrink-0 md:rotate-2 md:group-even:-rotate-2 lg:w-32">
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
