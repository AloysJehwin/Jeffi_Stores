// label: Numbers in heavy cells
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="numbers-title" className="border-b-4 border-secondary-900 bg-secondary-900 py-12 text-white md:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 id="numbers-title" className="font-mono text-sm font-bold uppercase tracking-widest text-primary-300">{w.numbers_title}</h2>
            <Stats limit={4} className="mt-8 flex flex-wrap gap-4">
              {s => (
                <div className="min-w-[9rem] grow basis-[calc(50%-1rem)] border-2 border-white p-5 md:basis-0">
                  <p className="font-display text-5xl font-bold leading-none text-primary-300 sm:text-6xl">{s.value}</p>
                  <p className="mt-3 font-mono text-sm uppercase tracking-wider text-white text-pretty">{s.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
