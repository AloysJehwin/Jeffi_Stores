// label: Three steps with huge numbers
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="steps-title" className="border-b-4 border-secondary-900 bg-surface py-12 text-secondary-900 md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 id="steps-title" className="max-w-3xl font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl text-balance">{w.steps_title}</h2>
            <ol className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
              <li className="flex flex-col border-4 border-secondary-900 bg-white">
                <span className="border-b-4 border-secondary-900 bg-primary-500 px-5 py-3 font-display text-6xl font-bold leading-none">1</span>
                <div className="p-5">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight text-balance">{w.step1_title}</h3>
                  <p className="mt-3 text-base text-pretty">{w.step1_text}</p>
                </div>
              </li>
              <li className="flex flex-col border-4 border-secondary-900 bg-white">
                <span className="border-b-4 border-secondary-900 bg-accent-500 px-5 py-3 font-display text-6xl font-bold leading-none">2</span>
                <div className="p-5">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight text-balance">{w.step2_title}</h3>
                  <p className="mt-3 text-base text-pretty">{w.step2_text}</p>
                </div>
              </li>
              <li className="flex flex-col border-4 border-secondary-900 bg-secondary-900 text-white">
                <span className="border-b-4 border-secondary-900 bg-white px-5 py-3 font-display text-6xl font-bold leading-none text-secondary-900">3</span>
                <div className="p-5">
                  <h3 className="font-display text-xl font-bold uppercase leading-tight text-white text-balance">{w.step3_title}</h3>
                  <p className="mt-3 text-base text-white/85 text-pretty">{w.step3_text}</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
