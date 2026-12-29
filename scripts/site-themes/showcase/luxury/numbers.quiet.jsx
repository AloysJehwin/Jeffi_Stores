// label: Numbers large in the light serif with small capital labels on a dark band, thin rules between them, two to a row on a phone
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-secondary-900 py-20 text-white md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="mx-auto max-w-2xl break-words text-center font-display text-base font-normal uppercase leading-snug tracking-[0.24em] text-primary-300 sm:text-lg text-balance">{w.numbers_title}</h2>
            <Stats className="mt-10 flex flex-wrap border-b border-primary-300/40 sm:mt-12 md:border-t">
              {st => (
                <div className="flex min-w-0 grow basis-1/2 flex-col items-center border-t border-primary-300/40 px-3 py-8 text-center even:border-s md:basis-0 md:border-s md:border-t-0 md:px-6 md:py-12 md:first:border-s-0">
                  <p className="max-w-full break-words font-display text-4xl font-light leading-none tabular-nums text-primary-300 sm:text-5xl lg:text-6xl">{st.value}</p>
                  <p className="mt-4 max-w-full break-words text-xs font-medium uppercase tracking-[0.24em] text-white/90">{st.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
