// label: Three reasons in centred columns with thin vertical rules between them on a light page; on a phone they stack between thin rules
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface py-20 text-secondary-900 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="mx-auto max-w-3xl break-words text-center font-display text-2xl font-normal uppercase leading-snug tracking-[0.12em] sm:text-3xl lg:text-4xl text-balance">{w.why_title}</h2>
            <span aria-hidden="true" className="mx-auto mt-6 block h-px w-12 bg-primary-700" />
            <div className="mt-12 grid grid-cols-1 md:mt-16 md:grid-cols-3">
              <div className="pb-10 text-center md:px-8 md:py-2 lg:px-12">
                <h3 className="break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{w.why1_title}</h3>
                <p className="mx-auto mt-4 max-w-sm text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why1_text}</p>
              </div>
              <div className="border-t border-border-default py-10 text-center md:border-s md:border-t-0 md:px-8 md:py-2 lg:px-12">
                <h3 className="break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{w.why2_title}</h3>
                <p className="mx-auto mt-4 max-w-sm text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why2_text}</p>
              </div>
              <div className="border-t border-border-default pt-10 text-center md:border-s md:border-t-0 md:px-8 md:py-2 lg:px-12">
                <h3 className="break-words font-display text-lg font-normal uppercase leading-snug tracking-[0.12em] sm:text-xl text-balance">{w.why3_title}</h3>
                <p className="mx-auto mt-4 max-w-sm text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
