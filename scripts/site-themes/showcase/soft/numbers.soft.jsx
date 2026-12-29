// label: Numbers in white rounded chips on a pastel band, each number large and soft-coloured with its label under it, the chips always filling their row
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-50 px-5 py-14 text-secondary-900 sm:px-8 md:py-20">
          <div className="mx-auto max-w-5xl">
            <h2 className="mx-auto max-w-2xl break-words text-center font-display text-2xl font-semibold leading-tight sm:text-3xl text-balance">{w.numbers_title}</h2>
            <Stats limit={4} className="mt-8 flex flex-wrap gap-4 md:mt-10 md:gap-5">
              {st => (
                <div className="flex min-w-0 grow basis-[9rem] flex-col items-center gap-2 rounded-3xl bg-white px-5 py-7 text-center shadow-md shadow-primary-900/5 sm:basis-[12rem]">
                  <p className="max-w-full break-words font-display text-4xl font-semibold leading-none tabular-nums text-primary-700 sm:text-5xl">{st.value}</p>
                  <p className="max-w-full break-words text-sm font-medium leading-snug text-secondary-900/90">{st.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
