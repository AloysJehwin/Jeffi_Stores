// label: Services as tall picture cards on a dark band, the name centred under each; a service without a picture stands in a thin frame instead
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-secondary-900 py-20 text-white md:py-28">
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.services_title}</h2>
              <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-300" />
              {w.services_lead && <p className="mx-auto mt-6 max-w-prose text-base leading-relaxed text-white/90 sm:text-lg text-pretty">{w.services_lead}</p>}
            </div>
            <Services className="mt-14 grid grid-cols-1 gap-x-10 gap-y-14 sm:mt-16 md:grid-cols-2 md:gap-y-16">
              {s => (
                <article className="flex h-full flex-col text-center md:last:odd:col-span-2 md:last:odd:mx-auto md:last:odd:w-[calc(50%-1.25rem)]">
                  {s.image && <Image src={s.image} alt="" aspect="3:4" sizes="(min-width: 768px) 28rem, 100vw" className="w-full" />}
                  {s.image && (
                    <div className="px-2 pt-7">
                      <h3 className="break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{s.title}</h3>
                      {s.price && <p className="mt-2 font-display text-lg tabular-nums text-primary-300">{s.price}</p>}
                      {s.description && <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-white/90 text-pretty">{s.description}</p>}
                    </div>
                  )}
                  {!s.image && (
                    <div className="flex flex-1 flex-col items-center justify-center border border-primary-300/40 px-6 py-14 sm:px-10 sm:py-16">
                      <h3 className="break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{s.title}</h3>
                      <span aria-hidden="true" className="mt-5 block h-px w-10 bg-primary-300/60" />
                      {s.description && <p className="mx-auto mt-5 max-w-sm text-sm leading-relaxed text-white/90 text-pretty">{s.description}</p>}
                      {s.price && <p className="mt-5 font-display text-lg tabular-nums text-primary-300">{s.price}</p>}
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
