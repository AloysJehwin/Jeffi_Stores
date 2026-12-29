// label: Services as big rounded chips that wrap and fill each row, the price on a sticker on each
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-white px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.services_title}</h2>
              <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.services_lead}</p>
            </div>
            <Services layout="list" className="mt-10 flex flex-wrap gap-3 md:mt-14 md:gap-4">
              {s => (
                <div className="group flex min-w-0 grow basis-[15rem] items-center gap-4 rounded-[2rem] bg-primary-50 py-4 pe-4 ps-6 transition even:bg-accent-100 hover:-rotate-1 md:basis-[18rem] md:py-5">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-xl font-bold leading-snug text-secondary-900 text-balance break-words">{s.title}</h3>
                    {s.description && <p className="mt-1 text-sm text-secondary-900/80 text-pretty">{s.description}</p>}
                  </div>
                  {s.price && (
                    <span className="shrink-0 rotate-3 whitespace-nowrap rounded-full bg-accent-400 px-3 py-2 text-sm font-bold text-secondary-900 shadow-md shadow-primary-900/10 group-even:-rotate-3 group-even:bg-white">{s.price}</span>
                  )}
                </div>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
