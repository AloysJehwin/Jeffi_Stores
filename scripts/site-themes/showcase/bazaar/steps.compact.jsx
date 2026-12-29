// label: Three steps in one outlined strip ruled into cells, each number on a bright badge, arrows between them on wide screens
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-50 px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.steps_title}</h2>
            <ol className="mt-8 grid rounded-lg border border-secondary-900/15 bg-surface md:grid-cols-3">
              <li className="relative flex gap-4 p-5 sm:p-6">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-400 font-display text-lg font-extrabold text-secondary-900">1</span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-lg font-extrabold leading-snug text-balance">{w.step1_title}</h3>
                  <p className="mt-1 max-w-prose text-sm leading-relaxed text-secondary-900/90 text-pretty">{w.step1_text}</p>
                </div>
                <span aria-hidden="true" className="absolute -end-3.5 top-1/2 z-10 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-primary-700 text-white md:flex">
                  <Icon name="arrow-right" size="xs" className="rtl:-scale-x-100" />
                </span>
              </li>
              <li className="relative flex gap-4 border-t border-secondary-900/15 p-5 sm:p-6 md:border-s md:border-t-0">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-400 font-display text-lg font-extrabold text-secondary-900">2</span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-lg font-extrabold leading-snug text-balance">{w.step2_title}</h3>
                  <p className="mt-1 max-w-prose text-sm leading-relaxed text-secondary-900/90 text-pretty">{w.step2_text}</p>
                </div>
                <span aria-hidden="true" className="absolute -end-3.5 top-1/2 z-10 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-primary-700 text-white md:flex">
                  <Icon name="arrow-right" size="xs" className="rtl:-scale-x-100" />
                </span>
              </li>
              <li className="flex gap-4 border-t border-secondary-900/15 p-5 sm:p-6 md:border-s md:border-t-0">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-400 font-display text-lg font-extrabold text-secondary-900">3</span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-lg font-extrabold leading-snug text-balance">{w.step3_title}</h3>
                  <p className="mt-1 max-w-prose text-sm leading-relaxed text-secondary-900/90 text-pretty">{w.step3_text}</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
