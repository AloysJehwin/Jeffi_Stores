// label: The story in a glass panel, beside a photo when there is one
// needs: story
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="about" className="relative isolate overflow-hidden bg-surface py-16 md:py-28">
          <div aria-hidden="true" className="absolute -start-24 top-10 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute -end-20 bottom-0 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[26rem] md:w-[26rem]" />
          <BusinessPicture index={1}>
            {p => (
              <div className="mx-auto max-w-6xl px-5 sm:px-8">
                <div className={p.image ? "grid items-center gap-10 md:grid-cols-12 md:gap-12" : "mx-auto max-w-3xl"}>
                  {p.image && (
                    <div className="md:col-span-5">
                      <Reveal effect="fade">
                        <div className="relative">
                          <div aria-hidden="true" className="absolute -inset-3 rounded-[2.5rem] border border-white/50 bg-white/10 backdrop-blur-sm" />
                          <div className="relative overflow-hidden rounded-3xl border border-white/70 shadow-xl shadow-primary-900/15">
                            <Image src={p.image} alt={p.alt} aspect="4:5" fit="cover" sizes="(min-width: 768px) 40vw, 100vw" />
                          </div>
                        </div>
                      </Reveal>
                    </div>
                  )}
                  <div className={p.image ? "md:col-span-7" : "w-full"}>
                    <Reveal effect="fade-up" delay={0.1}>
                      <div className="rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-10">
                        <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/70 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-primary-700 text-pretty">
                          <Icon name="sparkles" size="xs" className="text-accent-700" />
                          {w.label.about}
                        </p>
                        <h2 className="mt-5 break-words font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.story_title}</h2>
                        <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.story_text}</p>
                      </div>
                    </Reveal>
                  </div>
                </div>
              </div>
            )}
          </BusinessPicture>
        </section>
      )}
    </Words>
  )
}
