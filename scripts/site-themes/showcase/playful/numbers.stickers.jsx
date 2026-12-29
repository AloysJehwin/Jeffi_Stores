// label: Numbers on round tilted stickers stuck side by side
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-white px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-5xl">
            <h2 className="mx-auto max-w-2xl text-center font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.numbers_title}</h2>
            <Stats layout="list" className="mt-12 flex flex-wrap items-center justify-center gap-x-3 gap-y-4 sm:gap-x-0 md:mt-16">
              {st => (
                <div className="flex aspect-square w-36 shrink-0 -rotate-6 flex-col items-center justify-center rounded-full bg-accent-400 p-4 text-center text-secondary-900 shadow-lg shadow-primary-900/15 even:rotate-6 even:bg-primary-700 even:text-white sm:-ms-3 sm:first:ms-0 md:w-44 lg:w-48">
                  <span className="block max-w-full font-display text-[1.75rem] font-bold leading-none break-words md:text-4xl">{st.value}</span>
                  <span className="mt-2 block max-w-full text-xs font-bold leading-tight break-words sm:text-sm">{st.label}</span>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
