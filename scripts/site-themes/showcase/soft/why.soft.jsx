// label: Three reasons in one rounded pastel panel on the white page, the heading at the start and the reasons beside it as a calm list, each led by a check in a small white circle
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto grid max-w-6xl gap-8 rounded-[2rem] bg-primary-50 px-6 py-10 sm:px-10 sm:py-12 md:grid-cols-12 md:gap-10 md:px-14 md:py-16">
            <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl md:col-span-5 text-balance">{w.why_title}</h2>
            <ul className="flex flex-col gap-7 md:col-span-7">
              <li className="flex gap-4">
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-primary-700 shadow-sm shadow-primary-900/5">
                  <Icon name="check" size="sm" />
                </span>
                <div className="min-w-0 pt-1">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{w.why1_title}</h3>
                  <p className="mt-1.5 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why1_text}</p>
                </div>
              </li>
              <li className="flex gap-4">
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-primary-700 shadow-sm shadow-primary-900/5">
                  <Icon name="check" size="sm" />
                </span>
                <div className="min-w-0 pt-1">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{w.why2_title}</h3>
                  <p className="mt-1.5 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why2_text}</p>
                </div>
              </li>
              <li className="flex gap-4">
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-primary-700 shadow-sm shadow-primary-900/5">
                  <Icon name="check" size="sm" />
                </span>
                <div className="min-w-0 pt-1">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-balance">{w.why3_title}</h3>
                  <p className="mt-1.5 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why3_text}</p>
                </div>
              </li>
            </ul>
          </div>
        </section>
      )}
    </Words>
  )
}
