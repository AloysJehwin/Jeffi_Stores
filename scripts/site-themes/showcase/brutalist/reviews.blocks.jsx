// label: Reviews as stamped blocks
// needs: reviews2
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="border-b-4 border-secondary-900 bg-accent-500 py-12 text-secondary-900 md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <header className="grid gap-6 border-b-4 border-secondary-900 pb-8 md:grid-cols-12 md:items-end">
              <div className="md:col-span-8">
                <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-white px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest">
                  <Icon name="quote" size="sm" />
                  {w.label.reviews}
                </p>
                <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.reviews_title}</h2>
              </div>
              <p className="border-s-4 border-secondary-900 ps-4 text-base md:col-span-4 md:text-lg text-pretty">{w.reviews_lead}</p>
            </header>
            <Testimonials limit={6} className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2">
              {t => (
                <div className="relative pb-2 pe-2 md:last:odd:col-span-2">
                  <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-secondary-900" />
                  <figure className="relative flex h-full flex-col border-2 border-secondary-900 bg-white p-6 sm:p-8">
                    {t.stars && <p className="font-mono text-lg tracking-widest text-primary-700" aria-label={`${w.label.rated} ${t.rating}/5`}>{t.stars}</p>}
                    <blockquote className="mt-4 flex-1">
                      <p className="text-lg font-medium leading-snug sm:text-xl text-pretty">{t.quote}</p>
                    </blockquote>
                    <figcaption className="mt-6 flex items-center gap-3 border-t-2 border-secondary-900 pt-4">
                      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-secondary-900 bg-primary-500 font-display font-bold uppercase">{t.initial}</span>
                      <span className="min-w-0">
                        <cite className="block break-words font-display font-bold uppercase not-italic">{t.name}</cite>
                        {t.source && <span className="block font-mono text-xs uppercase tracking-widest text-foreground-muted">{t.source}</span>}
                      </span>
                    </figcaption>
                  </figure>
                </div>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
