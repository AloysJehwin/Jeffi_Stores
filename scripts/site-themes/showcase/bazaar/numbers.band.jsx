// label: Numbers big and bold on a strong colour band, ruled into cells that always fill the row
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-700 px-4 py-10 text-white sm:px-6 md:py-14">
          <div className="mx-auto max-w-6xl">
            <h2 className="break-words font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl text-balance">{w.numbers_title}</h2>
            <div className="mt-6 overflow-hidden rounded-lg border border-white/25">
              <Stats limit={4} className="flex flex-wrap gap-px bg-white/25">
                {st => (
                  <div className="flex min-w-0 grow basis-[9rem] flex-col gap-1 bg-primary-700 px-4 py-5 sm:basis-[12rem] sm:px-5">
                    <p className="break-words font-display text-4xl font-extrabold leading-none tracking-tight tabular-nums sm:text-5xl">{st.value}</p>
                    <p className="break-words text-sm font-semibold leading-snug text-white/90">{st.label}</p>
                  </div>
                )}
              </Stats>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
