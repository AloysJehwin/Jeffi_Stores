// label: Numbers on a deep gradient band
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="numbers" className="relative isolate overflow-hidden bg-gradient-to-br from-primary-700 via-primary-800 to-secondary-900 py-14 md:py-20">
          <div aria-hidden="true" className="absolute -start-20 -top-24 -z-10 h-72 w-72 rounded-full bg-accent-500/40 blur-3xl md:h-96 md:w-96" />
          <div aria-hidden="true" className="absolute -bottom-28 end-0 -z-10 h-72 w-72 rounded-full bg-primary-400/40 blur-3xl md:h-96 md:w-96" />
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-white backdrop-blur-xl text-pretty">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent-400" />
              {w.numbers_title}
            </h2>
            <Stats limit={4} className="mt-8 flex flex-wrap gap-3 md:mt-10 md:gap-5">
              {s => (
                <div className="min-w-0 grow basis-[45%] rounded-3xl border border-white/20 bg-white/10 px-5 py-7 text-center shadow-lg shadow-secondary-900/20 backdrop-blur-xl md:basis-0 md:py-10">
                  <p className="break-words font-display text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl text-pretty">{s.value}</p>
                  <p className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-white/80 sm:text-sm text-pretty">{s.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
