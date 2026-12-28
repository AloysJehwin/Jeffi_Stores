// label: Three steps joined by a soft dotted path, each number in a pastel circle: centred columns on wide screens, a gentle path down the side on a phone
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <h2 className="mx-auto max-w-2xl break-words text-center font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.steps_title}</h2>
            <ol className="relative mt-12 grid gap-10 md:mt-16 md:grid-cols-3 md:gap-8 md:before:absolute md:before:inset-x-[16.67%] md:before:top-8 md:before:border-t-2 md:before:border-dotted md:before:border-primary-200">
              <li className="relative flex gap-5 before:absolute before:-bottom-10 before:start-[31px] before:top-16 before:border-s-2 before:border-dotted before:border-primary-200 md:flex-col md:items-center md:text-center md:before:hidden">
                <span aria-hidden="true" className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary-50 font-display text-2xl font-semibold text-primary-700 ring-8 ring-white">1</span>
                <div className="min-w-0 pt-3 md:pt-0">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{w.step1_title}</h3>
                  <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 md:mx-auto text-pretty">{w.step1_text}</p>
                </div>
              </li>
              <li className="relative flex gap-5 before:absolute before:-bottom-10 before:start-[31px] before:top-16 before:border-s-2 before:border-dotted before:border-primary-200 md:flex-col md:items-center md:text-center md:before:hidden">
                <span aria-hidden="true" className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary-50 font-display text-2xl font-semibold text-primary-700 ring-8 ring-white">2</span>
                <div className="min-w-0 pt-3 md:pt-0">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{w.step2_title}</h3>
                  <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 md:mx-auto text-pretty">{w.step2_text}</p>
                </div>
              </li>
              <li className="relative flex gap-5 md:flex-col md:items-center md:text-center">
                <span aria-hidden="true" className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary-50 font-display text-2xl font-semibold text-primary-700 ring-8 ring-white">3</span>
                <div className="min-w-0 pt-3 md:pt-0">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{w.step3_title}</h3>
                  <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 md:mx-auto text-pretty">{w.step3_text}</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
