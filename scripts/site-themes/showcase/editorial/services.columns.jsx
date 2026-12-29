// label: Services set in newspaper columns under a heavy rule, a thin rule between the columns
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="grid gap-5 border-t-4 border-secondary-900 pt-6 md:grid-cols-12 md:gap-10 md:pt-8">
              <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl md:col-span-7 lg:text-6xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 md:col-span-5 md:self-end md:text-lg text-pretty">{w.services_lead}</p>}
            </header>
            <Services className="mt-10 columns-1 gap-x-12 md:mt-14 md:has-[>:nth-child(2)]:columns-2 lg:has-[>:nth-child(3)]:columns-3 md:[column-rule:1px_solid]">
              {s => (
                <article className="mb-10 break-inside-avoid border-t border-secondary-900 pt-4">
                  {s.image && (
                    <div className="relative mb-4 aspect-[3/2] overflow-hidden bg-primary-50">
                      <div className="absolute inset-0">
                        <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 30vw, (min-width: 768px) 45vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  )}
                  <h3 className="break-words font-display text-2xl font-semibold leading-snug text-balance">{s.title}</h3>
                  {s.description && <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                  {s.price && <p className="mt-3 text-sm font-semibold uppercase tracking-[0.14em] text-primary-700">{s.price}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
