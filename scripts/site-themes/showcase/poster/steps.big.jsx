// label: Three steps on a loud band, each under a thick dark rule with a giant digit; on a phone the digit beside its words, on wide screens three columns with the digit on top
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-accent-400 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <h2 className="max-w-4xl break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.steps_title}</h2>
            <ol className="mt-10 grid gap-10 md:mt-14 md:grid-cols-3 md:gap-8">
              <li className="flex gap-5 border-t-8 border-secondary-900 pt-5 md:flex-col md:gap-0">
                <p aria-hidden="true" className="shrink-0 font-display text-8xl/[0.8] font-normal tracking-tight">1</p>
                <div className="min-w-0 md:mt-6">
                  <h3 className="break-words font-display text-3xl/[0.95] font-normal uppercase tracking-tight sm:text-4xl/[0.92] text-balance">{w.step1_title}</h3>
                  <p className="mt-3 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.step1_text}</p>
                </div>
              </li>
              <li className="flex gap-5 border-t-8 border-secondary-900 pt-5 md:flex-col md:gap-0">
                <p aria-hidden="true" className="shrink-0 font-display text-8xl/[0.8] font-normal tracking-tight">2</p>
                <div className="min-w-0 md:mt-6">
                  <h3 className="break-words font-display text-3xl/[0.95] font-normal uppercase tracking-tight sm:text-4xl/[0.92] text-balance">{w.step2_title}</h3>
                  <p className="mt-3 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.step2_text}</p>
                </div>
              </li>
              <li className="flex gap-5 border-t-8 border-secondary-900 pt-5 md:flex-col md:gap-0">
                <p aria-hidden="true" className="shrink-0 font-display text-8xl/[0.8] font-normal tracking-tight">3</p>
                <div className="min-w-0 md:mt-6">
                  <h3 className="break-words font-display text-3xl/[0.95] font-normal uppercase tracking-tight sm:text-4xl/[0.92] text-balance">{w.step3_title}</h3>
                  <p className="mt-3 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.step3_text}</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
