// label: Three reasons in heavy blocks
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="why-title" className="border-b-4 border-secondary-900 bg-surface py-12 text-secondary-900 md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 id="why-title" className="max-w-3xl font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl text-balance">{w.why_title}</h2>
            <div className="mt-10 grid grid-cols-1 border-4 border-secondary-900 md:grid-cols-3">
              <div className="border-b-4 border-secondary-900 bg-primary-500 p-6 md:border-b-0 md:border-e-4 md:p-8">
                <p className="font-mono text-sm font-bold">[01]</p>
                <h3 className="mt-6 font-display text-2xl font-bold uppercase leading-tight text-balance">{w.why1_title}</h3>
                <p className="mt-3 text-base text-pretty">{w.why1_text}</p>
              </div>
              <div className="border-b-4 border-secondary-900 bg-white p-6 md:border-b-0 md:border-e-4 md:p-8">
                <p className="font-mono text-sm font-bold">[02]</p>
                <h3 className="mt-6 font-display text-2xl font-bold uppercase leading-tight text-balance">{w.why2_title}</h3>
                <p className="mt-3 text-base text-pretty">{w.why2_text}</p>
              </div>
              <div className="bg-accent-500 p-6 md:p-8">
                <p className="font-mono text-sm font-bold">[03]</p>
                <h3 className="mt-6 font-display text-2xl font-bold uppercase leading-tight text-balance">{w.why3_title}</h3>
                <p className="mt-3 text-base text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
