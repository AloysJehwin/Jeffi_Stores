// label: Three steps on a line
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="steps-title" className="bg-surface py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 id="steps-title" className="max-w-2xl font-display text-3xl tracking-tight text-foreground sm:text-4xl text-balance">{w.steps_title}</h2>
            <ol className="mt-12 grid grid-cols-1 gap-10 md:mt-16 md:grid-cols-3 md:gap-0">
              <li className="relative md:pe-10">
                <div className="flex items-center gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-foreground text-sm font-medium tabular-nums text-foreground">1</span>
                  <span aria-hidden="true" className="hidden h-px flex-1 bg-border-default md:block" />
                </div>
                <h3 className="mt-6 font-display text-xl tracking-tight text-foreground text-balance">{w.step1_title}</h3>
                <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.step1_text}</p>
              </li>
              <li className="relative md:pe-10">
                <div className="flex items-center gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-foreground text-sm font-medium tabular-nums text-foreground">2</span>
                  <span aria-hidden="true" className="hidden h-px flex-1 bg-border-default md:block" />
                </div>
                <h3 className="mt-6 font-display text-xl tracking-tight text-foreground text-balance">{w.step2_title}</h3>
                <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.step2_text}</p>
              </li>
              <li className="relative">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-700 text-sm font-medium tabular-nums text-white">3</span>
                <h3 className="mt-6 font-display text-xl tracking-tight text-foreground text-balance">{w.step3_title}</h3>
                <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.step3_text}</p>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
