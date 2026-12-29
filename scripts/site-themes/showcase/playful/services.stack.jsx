// label: Services as a staggered stack of rounded rows with the price on a small tilted sticker
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-primary-50 px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto flex max-w-6xl flex-col gap-12 lg:flex-row lg:gap-16">
            <div className="lg:w-[36%] lg:shrink-0">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.services_title}</h2>
              <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.services_lead}</p>
            </div>
            <Services layout="list" className="flex min-w-0 flex-col gap-6 lg:flex-1">
              {s => (
                <article className="group relative flex items-center gap-4 rounded-3xl bg-white p-5 shadow-md shadow-primary-900/5 sm:gap-5 sm:p-6 md:odd:me-10 md:even:ms-10">
                  {s.image && (
                    <div className="w-20 shrink-0 -rotate-3 overflow-hidden rounded-2xl shadow-md shadow-primary-900/10 sm:w-24">
                      <Image src={s.image} alt={s.title} aspect="1:1" sizes="96px" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-xl font-bold leading-snug text-secondary-900 text-balance break-words sm:text-2xl">{s.title}</h3>
                    {s.description && <p className="mt-1.5 max-w-prose text-base text-secondary-900/80 text-pretty">{s.description}</p>}
                  </div>
                  {s.price && (
                    <span className="absolute -top-3 end-5 rotate-3 whitespace-nowrap rounded-full bg-accent-400 px-3 py-1 text-sm font-bold text-secondary-900 shadow-md shadow-primary-900/10 group-even:-rotate-3">{s.price}</span>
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
