// label: Three reasons on a dark strip as a tidy list beside the heading, each led by a bright check badge
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-secondary-900 px-4 py-12 text-white sm:px-6 md:py-16">
          <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-12 md:gap-10">
            <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl md:col-span-4 text-balance">{w.why_title}</h2>
            <ul className="flex flex-col gap-6 md:col-span-8">
              <li className="flex gap-4">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-400 text-secondary-900">
                  <Icon name="check" size="sm" />
                </span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-xl font-extrabold leading-snug text-balance">{w.why1_title}</h3>
                  <p className="mt-1 max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.why1_text}</p>
                </div>
              </li>
              <li className="flex gap-4 border-t border-white/20 pt-6">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-400 text-secondary-900">
                  <Icon name="check" size="sm" />
                </span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-xl font-extrabold leading-snug text-balance">{w.why2_title}</h3>
                  <p className="mt-1 max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.why2_text}</p>
                </div>
              </li>
              <li className="flex gap-4 border-t border-white/20 pt-6">
                <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-400 text-secondary-900">
                  <Icon name="check" size="sm" />
                </span>
                <div className="min-w-0">
                  <h3 className="break-words font-display text-xl font-extrabold leading-snug text-balance">{w.why3_title}</h3>
                  <p className="mt-1 max-w-prose text-base leading-relaxed text-white/90 text-pretty">{w.why3_text}</p>
                </div>
              </li>
            </ul>
          </div>
        </section>
      )}
    </Words>
  )
}
