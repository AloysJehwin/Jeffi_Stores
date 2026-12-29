// label: Three reasons as three colour blocks of falling size, bright, loud and dark, pasted at stepped heights on wide screens and stepped in from alternate sides on a phone
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <h2 className="max-w-4xl break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-primary-700 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.why_title}</h2>
            <div className="mt-10 flex flex-col gap-2 sm:gap-3 md:mt-14 lg:flex-row lg:items-start">
              <div className="min-w-0 bg-primary-700 p-6 text-white sm:p-10 lg:w-5/12 lg:p-12">
                <h3 className="break-words font-display text-4xl/[0.92] font-normal uppercase tracking-tight sm:text-5xl/[0.9] text-balance">{w.why1_title}</h3>
                <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.why1_text}</p>
              </div>
              <div className="me-6 min-w-0 bg-accent-400 p-6 text-secondary-900 sm:me-20 sm:p-10 lg:me-0 lg:mt-16 lg:w-4/12">
                <h3 className="break-words font-display text-3xl/[0.95] font-normal uppercase tracking-tight sm:text-4xl/[0.92] text-balance">{w.why2_title}</h3>
                <p className="mt-4 max-w-prose leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.why2_text}</p>
              </div>
              <div className="ms-10 min-w-0 bg-secondary-900 p-6 text-white sm:ms-40 sm:p-8 lg:ms-0 lg:mt-32 lg:w-3/12">
                <h3 className="break-words font-display text-2xl/[1] font-normal uppercase tracking-tight text-accent-400 sm:text-3xl/[0.95] text-balance">{w.why3_title}</h3>
                <p className="mt-4 max-w-prose leading-relaxed text-white/90 text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
