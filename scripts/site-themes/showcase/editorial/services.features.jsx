// label: Each service a short feature with a large serif title, its picture beside it when it has one, sides alternating on wide screens
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="max-w-3xl">
              <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </header>
            <Services layout="list" className="mt-12 border-b border-secondary-900 md:mt-16">
              {s => (
                <article className="flex flex-col gap-6 border-t border-secondary-900 py-10 md:flex-row md:items-center md:gap-12 md:py-14 md:even:flex-row-reverse">
                  {s.image && (
                    <div className="relative aspect-[4/3] overflow-hidden bg-primary-50 md:w-5/12 md:shrink-0">
                      <div className="absolute inset-0">
                        <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 768px) 40vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  )}
                  <div className={s.image ? "min-w-0 flex-1" : "min-w-0 flex-1 md:grid md:grid-cols-12 md:items-baseline md:gap-12"}>
                    <h3 className="break-words font-display text-3xl font-normal leading-tight tracking-tight sm:text-4xl md:col-span-5 text-balance">{s.title}</h3>
                    <div className={s.image ? "mt-4" : "mt-4 md:col-span-7 md:mt-0"}>
                      {s.description && <p className="max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                      {s.price && <p className="mt-4 text-sm font-semibold uppercase tracking-[0.14em] text-primary-700">{s.price}</p>}
                    </div>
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
