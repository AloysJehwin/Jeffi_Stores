// label: Numbers in a ruled box like a data panel on a dark band, the cells always filling their row
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-secondary-900 py-14 text-white md:py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="max-w-3xl break-words font-display text-3xl font-normal leading-tight tracking-tight sm:text-4xl text-balance">{w.numbers_title}</h2>
            <Stats limit={4} className="mt-8 flex flex-wrap gap-px border border-white/40 bg-white/40 md:mt-10">
              {st => (
                <div className="flex min-w-0 grow basis-[9rem] flex-col sm:basis-[40%] lg:basis-0 justify-between gap-4 bg-secondary-900 px-5 py-6 lg:px-7 lg:py-8">
                  <p className="break-words font-display text-4xl font-normal leading-none tracking-tight tabular-nums lg:text-5xl xl:text-6xl">{st.value}</p>
                  <p className="break-words text-xs font-semibold uppercase tracking-[0.18em] text-white/90">{st.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
