// label: Reviews as letters to the editor, one under another between rules, each signed with the name
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="reviews" className="bg-primary-50 py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <header className="text-center">
              <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.reviews_title}</h2>
              {w.reviews_lead && <p className="mx-auto mt-4 max-w-prose text-base leading-relaxed text-secondary-900/90 md:text-lg text-pretty">{w.reviews_lead}</p>}
            </header>
            <Testimonials limit={4} layout="list" className="mt-10 border-t border-secondary-900 md:mt-14">
              {t => (
                <figure className="border-b border-secondary-900 py-8 md:py-10">
                  <blockquote>
                    <p className="break-words font-display text-xl leading-relaxed sm:text-2xl text-pretty">{t.quote}</p>
                  </blockquote>
                  <figcaption className="mt-5 flex flex-wrap items-baseline justify-end gap-x-4 gap-y-1 text-end">
                    <cite className="break-words font-display text-xl italic">— {t.name}</cite>
                    {t.source && <span className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-900/90">{t.source}</span>}
                    {t.rating && (
                      <span className="inline-flex items-center gap-1 text-sm text-secondary-900" aria-label={`${w.label.rated} ${t.rating}/5`}><Icon name="star" size="xs" className="text-accent-600" />{t.rating}/5</span>
                    )}
                  </figcaption>
                </figure>
              )}
            </Testimonials>
          </div>
        </section>
      )}
    </Words>
  )
}
