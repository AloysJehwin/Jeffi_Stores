// label: The story in a compact block on a tinted band beside a crisp picture; without one, a single tidy column
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <BusinessPicture index={1}>
          {p => (
            <section id="about" className="bg-primary-50 px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
              <div className={p.image ? "mx-auto grid max-w-6xl items-center gap-8 md:grid-cols-12 md:gap-10" : "mx-auto max-w-3xl"}>
                {p.image && (
                  <div className="md:col-span-5">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-primary-100">
                      <div className="absolute inset-0">
                        <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 40vw, 100vw" className="h-full w-full object-cover" />
                      </div>
                    </div>
                  </div>
                )}
                <div className={p.image ? "min-w-0 md:col-span-7" : "min-w-0"}>
                  <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.story_title}</h2>
                  <p className="mt-4 max-w-prose whitespace-pre-line break-words text-base leading-relaxed text-secondary-900/90 sm:text-lg text-pretty">{w.story_text}</p>
                </div>
              </div>
            </section>
          )}
        </BusinessPicture>
      )}
    </Words>
  )
}
