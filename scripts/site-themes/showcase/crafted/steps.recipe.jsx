// label: Three steps written like a recipe card: one stitched card, each step's number in a small round mark
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-accent-100 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-4xl rounded-3xl rounded-ss-[3.5rem] border-2 border-dashed border-primary-700/40 bg-surface p-6 sm:p-10 md:p-14">
            <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.steps_title}</h2>
            <ol className="mt-8 md:mt-10">
              <li className="flex gap-5">
                <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 font-display text-xl text-white">1</span>
                <div className="min-w-0 flex-1 border-b border-dashed border-primary-700/30 pb-7">
                  <h3 className="break-words font-display text-2xl font-semibold leading-snug text-balance">{w.step1_title}</h3>
                  <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step1_text}</p>
                </div>
              </li>
              <li className="mt-7 flex gap-5">
                <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 font-display text-xl text-white">2</span>
                <div className="min-w-0 flex-1 border-b border-dashed border-primary-700/30 pb-7">
                  <h3 className="break-words font-display text-2xl font-semibold leading-snug text-balance">{w.step2_title}</h3>
                  <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step2_text}</p>
                </div>
              </li>
              <li className="mt-7 flex gap-5">
                <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-700 font-display text-xl text-white">3</span>
                <div className="min-w-0 flex-1">
                  <h3 className="break-words font-display text-2xl font-semibold leading-snug text-balance">{w.step3_title}</h3>
                  <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.step3_text}</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      )}
    </Words>
  )
}
