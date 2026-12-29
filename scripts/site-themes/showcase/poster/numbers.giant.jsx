// label: Numbers giant in the display type and the loud colour on a dark band under a thick bright rule, two to a row on a phone and all in one row on wide screens, always filling the row
// needs: numbers2
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-secondary-900 px-5 py-16 text-white sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <h2 className="max-w-4xl break-words font-display text-4xl/[0.92] font-normal uppercase tracking-tight sm:text-5xl/[0.9] lg:text-6xl/[0.9] text-balance">{w.numbers_title}</h2>
            <Stats limit={4} className="mt-10 flex flex-wrap gap-x-8 gap-y-10 border-t-8 border-primary-700 pt-10 md:mt-14">
              {st => (
                <div className="flex min-w-0 grow basis-[9rem] flex-col sm:basis-[40%] lg:basis-0">
                  <p className="break-words font-display text-6xl/[0.85] font-normal tracking-tight text-accent-400 tabular-nums sm:text-7xl/[0.85] xl:text-8xl/[0.85]">{st.value}</p>
                  <p className="mt-4 max-w-[18rem] break-words font-display text-xl/[1.05] font-normal uppercase tracking-wide text-white/90">{st.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
