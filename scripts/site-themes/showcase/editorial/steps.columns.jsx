// label: Three steps as numbered columns with rules between them, the large numerals the only decoration
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="max-w-3xl break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.steps_title}</h2>
            <ol className="mt-10 grid border-t border-secondary-900 md:mt-14 md:grid-cols-3">
              <li className="py-8 md:pe-8">
                <p aria-hidden="true" className="font-display text-6xl font-normal leading-none tracking-tight md:text-7xl">1</p>
                <h3 className="mt-6 break-words font-display text-2xl font-semibold leading-snug text-balance">{w.step1_title}</h3>
                <p className="mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step1_text}</p>
              </li>
              <li className="border-t border-secondary-900 py-8 md:border-s md:border-t-0 md:px-8">
                <p aria-hidden="true" className="font-display text-6xl font-normal leading-none tracking-tight md:text-7xl">2</p>
                <h3 className="mt-6 break-words font-display text-2xl font-semibold leading-snug text-balance">{w.step2_title}</h3>
                <p className="mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step2_text}</p>
              </li>
              <li className="border-t border-secondary-900 py-8 md:border-s md:border-t-0 md:ps-8">
                <p aria-hidden="true" className="font-display text-6xl font-normal leading-none tracking-tight md:text-7xl">3</p>
                <h3 className="mt-6 break-words font-display text-2xl font-semibold leading-snug text-balance">{w.step3_title}</h3>
                <p className="mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step3_text}</p>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
