// label: Three steps along a dotted path, each on a numbered round sticker
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-white px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-6xl">
            <h2 className="mx-auto max-w-2xl font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-center md:text-5xl">{w.steps_title}</h2>
            <div className="relative mt-14 md:mt-20">
              <span aria-hidden="true" className="absolute inset-x-[17%] top-[1.625rem] hidden border-t-4 border-dotted border-primary-300 md:block" />
              <ol className="relative flex flex-col gap-12 md:flex-row md:gap-8">
                <li className="relative flex gap-5 md:flex-1 md:flex-col md:items-center md:text-center">
                  <span aria-hidden="true" className="absolute -bottom-10 start-[1.625rem] top-16 border-s-4 border-dotted border-primary-300 md:hidden" />
                  <span aria-hidden="true" className="flex h-14 w-14 shrink-0 -rotate-6 items-center justify-center rounded-full bg-primary-700 font-display text-2xl font-bold text-white shadow-lg shadow-primary-900/20">1</span>
                  <div className="min-w-0 pt-2 md:pt-0">
                    <h3 className="font-display text-2xl font-bold leading-tight text-secondary-900 text-balance break-words">{w.step1_title}</h3>
                    <p className="mt-2 max-w-xs text-base text-secondary-900/80 text-pretty md:mx-auto">{w.step1_text}</p>
                  </div>
                </li>
                <li className="relative flex gap-5 md:flex-1 md:flex-col md:items-center md:text-center">
                  <span aria-hidden="true" className="absolute -bottom-10 start-[1.625rem] top-16 border-s-4 border-dotted border-primary-300 md:hidden" />
                  <span aria-hidden="true" className="flex h-14 w-14 shrink-0 rotate-6 items-center justify-center rounded-full bg-accent-400 font-display text-2xl font-bold text-secondary-900 shadow-lg shadow-primary-900/15">2</span>
                  <div className="min-w-0 pt-2 md:pt-0">
                    <h3 className="font-display text-2xl font-bold leading-tight text-secondary-900 text-balance break-words">{w.step2_title}</h3>
                    <p className="mt-2 max-w-xs text-base text-secondary-900/80 text-pretty md:mx-auto">{w.step2_text}</p>
                  </div>
                </li>
                <li className="flex gap-5 md:flex-1 md:flex-col md:items-center md:text-center">
                  <span aria-hidden="true" className="flex h-14 w-14 shrink-0 -rotate-3 items-center justify-center rounded-full bg-primary-700 font-display text-2xl font-bold text-white shadow-lg shadow-primary-900/20">3</span>
                  <div className="min-w-0 pt-2 md:pt-0">
                    <h3 className="font-display text-2xl font-bold leading-tight text-secondary-900 text-balance break-words">{w.step3_title}</h3>
                    <p className="mt-2 max-w-xs text-base text-secondary-900/80 text-pretty md:mx-auto">{w.step3_text}</p>
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
