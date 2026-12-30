// label: Three reasons on glass
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="why-title" className="relative isolate overflow-hidden bg-surface py-16 md:py-24">
          <div aria-hidden="true" className="absolute -end-20 top-10 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl" />
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 id="why-title" className="max-w-2xl font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl text-balance">{w.why_title}</h2>
            <div className="mt-10 grid gap-4 md:grid-cols-3 md:gap-6">
              <div className="rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 text-white">
                  <Icon name="message-circle" size="sm" />
                </span>
                <h3 className="mt-5 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{w.why1_title}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary-700 text-pretty">{w.why1_text}</p>
              </div>
              <div className="rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 text-white">
                  <Icon name="sparkles" size="sm" />
                </span>
                <h3 className="mt-5 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{w.why2_title}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary-700 text-pretty">{w.why2_text}</p>
              </div>
              <div className="rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-8">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-primary-700 to-accent-700 text-white">
                  <Icon name="hand-heart" size="sm" />
                </span>
                <h3 className="mt-5 font-display text-xl font-semibold tracking-tight text-secondary-900 text-balance">{w.why3_title}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary-700 text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
