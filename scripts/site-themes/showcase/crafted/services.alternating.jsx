// label: Each service as a picture and words side by side, the sides changing from one to the next, the price on a soft round tag
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-primary-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.services_title}</h2>
              {w.services_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.services_lead}</p>}
            </div>
            <Services layout="list" className="mt-12 flex flex-col gap-12 md:mt-16 md:gap-16">
              {s => (
                <article className="flex flex-col gap-6 md:flex-row md:items-center md:gap-12 md:even:flex-row-reverse">
                  {s.image && (
                    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl rounded-ss-[3rem] bg-primary-100 shadow-lg shadow-secondary-900/10 md:w-1/2 md:shrink-0">
                      <div className="absolute inset-0">
                        <Image src={s.image} alt={s.title} aspect="auto" fit="cover" sizes="(min-width: 768px) 45vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  )}
                  <div className={s.image ? "min-w-0 flex-1" : "min-w-0 flex-1 border-t border-dashed border-primary-700/40 pt-6"}>
                    <h3 className="break-words font-display text-3xl font-medium leading-tight tracking-tight text-balance">{s.title}</h3>
                    {s.description && <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{s.description}</p>}
                    {s.price && <p className="mt-5 inline-flex rounded-full bg-surface px-4 py-1.5 font-display text-lg italic text-primary-700">{s.price}</p>}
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
