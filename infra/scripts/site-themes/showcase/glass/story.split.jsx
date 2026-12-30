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
                      <div className="relative">
                        <div aria-hidden="true" className="absolute -inset-3 rounded-[2.5rem] border border-white/50 bg-white/10 backdrop-blur-sm" />
                        <div className="relative aspect-[4/3] overflow-hidden rounded-3xl border border-white/70 shadow-xl shadow-primary-900/15 md:aspect-[4/5]">
                          <div className="absolute inset-0">
                            <Image src={p.image} alt={p.alt} aspect="auto" fit="cover" sizes="(min-width: 768px) 40vw, 100vw" className="h-full w-full object-cover" />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  <div className={p.image ? "md:col-span-7" : "w-full"}>
                    <div className="rounded-3xl border border-white/70 bg-white/60 p-6 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-10">
                      <h2 className="break-words font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.story_title}</h2>
                      <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.story_text}</p>
                    </div>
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
