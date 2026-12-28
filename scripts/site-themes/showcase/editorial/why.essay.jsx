// label: Three reasons as a short essay in three ruled columns, each paragraph opening with its heading run in, no boxes and no icons
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="max-w-3xl break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.why_title}</h2>
            <div className="mt-10 grid border-t border-secondary-900 md:mt-14 md:grid-cols-3">
              <div className="max-w-prose break-words py-8 md:pe-8">
                <h3 className="inline font-display text-xl font-semibold leading-relaxed text-balance">{w.why1_title}</h3>
                <span aria-hidden="true" className="px-2 font-display text-xl">—</span>
                <p className="inline text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.why1_text}</p>
              </div>
              <div className="max-w-prose break-words border-t border-secondary-900 py-8 md:border-s md:border-t-0 md:px-8">
                <h3 className="inline font-display text-xl font-semibold leading-relaxed text-balance">{w.why2_title}</h3>
                <span aria-hidden="true" className="px-2 font-display text-xl">—</span>
                <p className="inline text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.why2_text}</p>
              </div>
              <div className="max-w-prose break-words border-t border-secondary-900 py-8 md:border-s md:border-t-0 md:ps-8">
                <h3 className="inline font-display text-xl font-semibold leading-relaxed text-balance">{w.why3_title}</h3>
                <span aria-hidden="true" className="px-2 font-display text-xl">—</span>
                <p className="inline text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
