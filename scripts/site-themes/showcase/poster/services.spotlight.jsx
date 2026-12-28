// label: The first service as a big bright feature block, with its picture when it has one, and the rest as a tight list between thick rules beside it on wide screens and under it on a phone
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
            <Services limit={5} className="mt-10 grid gap-x-10 md:mt-14 lg:grid-cols-2">
              {s => (
                <article className="group flex min-w-0 flex-col border-t-4 border-secondary-900 py-6 first:mb-6 first:border-t-0 first:bg-primary-700 first:px-6 first:py-8 first:text-white sm:first:px-10 sm:first:py-12 lg:first:mb-0 lg:first:row-span-4 lg:[&:first-child:nth-last-child(4)]:row-span-3 lg:[&:first-child:nth-last-child(3)]:row-span-2 lg:[&:first-child:nth-last-child(2)]:row-span-1 lg:[&:only-child]:col-span-2 lg:[&:only-child]:row-span-1">
                  {s.image && (
                    <div className="-mx-6 -mt-8 mb-8 hidden group-first:block sm:-mx-10 sm:-mt-12">
                      <Image src={s.image} alt={s.title} aspect="16:9" fit="cover" sizes="(min-width: 1024px) 50vw, 100vw" />
                    </div>
                  )}
                  <h3 className="break-words font-display text-2xl/[1] font-normal uppercase tracking-tight sm:text-3xl/[0.95] group-first:text-5xl/[0.9] sm:group-first:text-6xl/[0.9] text-balance">{s.title}</h3>
                  {s.description && <p className="mt-3 max-w-prose break-words leading-relaxed opacity-90 group-first:mt-5 group-first:text-lg text-pretty">{s.description}</p>}
                  {s.price && <p className="mt-4 self-start break-words bg-accent-400 px-3 py-2 font-display text-xl/[1] font-normal uppercase tracking-tight text-secondary-900 group-first:mt-8 group-first:px-4 group-first:py-3 group-first:text-3xl/[1]">{s.price}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
