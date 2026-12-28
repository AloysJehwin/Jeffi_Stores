// label: Three reasons in quiet columns
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="why-title" className="bg-surface-secondary py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 id="why-title" className="max-w-2xl font-display text-3xl tracking-tight text-foreground sm:text-4xl text-balance">{w.why_title}</h2>
            <div className="mt-12 grid grid-cols-1 gap-10 md:mt-16 md:grid-cols-3 md:gap-12">
              <div className="border-t border-foreground pt-6">
                <p className="text-sm font-medium tabular-nums text-accent-700">01</p>
                <h3 className="mt-4 font-display text-xl tracking-tight text-foreground text-balance">{w.why1_title}</h3>
                <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.why1_text}</p>
              </div>
              <div className="border-t border-foreground pt-6">
                <p className="text-sm font-medium tabular-nums text-accent-700">02</p>
                <h3 className="mt-4 font-display text-xl tracking-tight text-foreground text-balance">{w.why2_title}</h3>
                <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.why2_text}</p>
              </div>
              <div className="border-t border-foreground pt-6">
                <p className="text-sm font-medium tabular-nums text-accent-700">03</p>
                <h3 className="mt-4 font-display text-xl tracking-tight text-foreground text-balance">{w.why3_title}</h3>
                <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
