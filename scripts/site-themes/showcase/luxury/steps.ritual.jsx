// label: Three steps as a calm centred sequence on a light page, each number small in a thin circle, the steps joined by a thin line
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface py-20 text-secondary-900 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="mx-auto max-w-3xl break-words text-center font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.steps_title}</h2>
            <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
            <div className="relative mt-14 md:mt-16">
              <span aria-hidden="true" className="absolute end-[16.66%] start-[16.66%] top-[1.375rem] hidden h-px bg-secondary-900/30 md:block" />
              <ol className="relative grid grid-cols-1 md:grid-cols-3 md:gap-10">
                <li className="flex flex-col items-center text-center">
                  <span aria-hidden="true" className="relative flex h-11 w-11 items-center justify-center rounded-full border border-primary-700 bg-surface font-display text-base tabular-nums text-primary-700">1</span>
                  <h3 className="mt-6 break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{w.step1_title}</h3>
                  <p className="mx-auto mt-3 max-w-xs text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step1_text}</p>
                </li>
                <li className="flex flex-col items-center text-center before:my-6 before:block before:h-12 before:w-px before:bg-secondary-900/30 md:before:hidden">
                  <span aria-hidden="true" className="relative flex h-11 w-11 items-center justify-center rounded-full border border-primary-700 bg-surface font-display text-base tabular-nums text-primary-700">2</span>
                  <h3 className="mt-6 break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{w.step2_title}</h3>
                  <p className="mx-auto mt-3 max-w-xs text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step2_text}</p>
                </li>
                <li className="flex flex-col items-center text-center before:my-6 before:block before:h-12 before:w-px before:bg-secondary-900/30 md:before:hidden">
                  <span aria-hidden="true" className="relative flex h-11 w-11 items-center justify-center rounded-full border border-primary-700 bg-surface font-display text-base tabular-nums text-primary-700">3</span>
                  <h3 className="mt-6 break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{w.step3_title}</h3>
                  <p className="mx-auto mt-3 max-w-xs text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step3_text}</p>
                </li>
              </ol>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
