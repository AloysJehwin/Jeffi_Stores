// label: Numbers on paper tags with a punched hole, laid in a row on a dark band and always filling it
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-secondary-900 px-5 py-14 text-white sm:px-8 md:py-20">
          <div className="mx-auto max-w-6xl">
            <h2 className="max-w-3xl break-words font-display text-3xl font-medium leading-tight tracking-tight sm:text-4xl text-balance">{w.numbers_title}</h2>
            <Stats limit={4} className="mt-8 flex flex-wrap gap-4 md:mt-10 md:gap-6">
              {st => (
                <div className="relative flex min-w-0 grow basis-[9rem] flex-col gap-2 rounded-xl rounded-ss-[1.75rem] bg-surface px-5 pb-5 pt-9 text-secondary-900 sm:basis-[12rem]">
                  <span aria-hidden="true" className="absolute start-5 top-4 h-2.5 w-2.5 rounded-full bg-secondary-900" />
                  <p className="break-words font-display text-4xl font-medium leading-none tracking-tight text-primary-700 tabular-nums sm:text-5xl">{st.value}</p>
                  <p className="break-words text-sm leading-snug text-secondary-900/90">{st.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
