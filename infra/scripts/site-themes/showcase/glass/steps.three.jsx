// label: Three steps on glass
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="steps-title" className="relative isolate overflow-hidden bg-gradient-to-b from-surface to-primary-50 py-16 md:py-24">
          <div aria-hidden="true" className="absolute -end-24 bottom-0 -z-10 h-80 w-80 rounded-full bg-accent-300/40 blur-3xl" />
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 id="steps-title" className="max-w-2xl font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl text-balance">{w.steps_title}</h2>
            <ol className="mt-10 grid gap-4 md:grid-cols-3 md:gap-6">
              <li className="relative rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                <span aria-hidden="true" className="font-display text-5xl font-bold tracking-tight text-primary-700/30">01</span>
                <h3 className="mt-3 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{w.step1_title}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary-700 text-pretty">{w.step1_text}</p>
              </li>
              <li className="relative rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                <span aria-hidden="true" className="font-display text-5xl font-bold tracking-tight text-primary-700/30">02</span>
                <h3 className="mt-3 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{w.step2_title}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary-700 text-pretty">{w.step2_text}</p>
              </li>
              <li className="relative rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                <span aria-hidden="true" className="font-display text-5xl font-bold tracking-tight text-primary-700/30">03</span>
                <h3 className="mt-3 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{w.step3_title}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary-700 text-pretty">{w.step3_text}</p>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
