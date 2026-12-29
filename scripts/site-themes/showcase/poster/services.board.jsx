// label: Services as a board of solid blocks in turning colours, bright, loud and dark, one to a row on a phone, two from small screens and three on wide ones, the last row always closed
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <header className="max-w-4xl">
              <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-primary-700 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </header>
            <Services limit={9} className="mt-10 flex flex-wrap gap-2 sm:gap-3 md:mt-14">
              {s => (
                <article className="flex min-w-0 grow basis-full flex-col bg-primary-700 text-white sm:basis-[45%] lg:basis-[30%] max-lg:[&:nth-child(3n+2)]:bg-accent-400 max-lg:[&:nth-child(3n+2)]:text-secondary-900 max-lg:[&:nth-child(3n)]:bg-secondary-900 lg:even:bg-accent-400 lg:even:text-secondary-900 lg:[&:nth-child(4n+3)]:bg-secondary-900">
                  {s.image && <Image src={s.image} alt={s.title} aspect="16:9" fit="cover" sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="max-h-72 w-full" />}
                  <div className="flex flex-1 flex-col justify-between gap-8 p-6 sm:p-8">
                    <div>
                      <h3 className="break-words font-display text-3xl/[0.95] font-normal uppercase tracking-tight sm:text-4xl/[0.92] text-balance">{s.title}</h3>
                      {s.description && <p className="mt-4 max-w-prose break-words leading-relaxed opacity-90 text-pretty">{s.description}</p>}
                    </div>
                    {s.price && <p className="break-words font-display text-4xl/[1] font-normal uppercase tracking-tight sm:text-5xl/[1]">{s.price}</p>}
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
