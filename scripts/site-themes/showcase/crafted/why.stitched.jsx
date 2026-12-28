// label: Three reasons in stitched panels: the first large and tinted, the other two beside it, one above the other
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <h2 className="max-w-3xl break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.why_title}</h2>
            <div className="mt-10 grid grid-cols-1 gap-5 md:mt-14 md:grid-cols-2 md:grid-rows-2 md:gap-6">
              <div className="flex flex-col justify-end rounded-3xl rounded-ss-[3.5rem] border-2 border-dashed border-primary-700/40 bg-primary-50 p-7 sm:p-10 md:row-span-2 md:min-h-[24rem]">
                <h3 className="break-words font-display text-3xl font-medium leading-tight tracking-tight sm:text-4xl text-balance">{w.why1_title}</h3>
                <p className="mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.why1_text}</p>
              </div>
              <div className="rounded-3xl border-2 border-dashed border-primary-700/40 p-7 sm:p-8">
                <h3 className="break-words font-display text-2xl font-semibold leading-snug text-balance">{w.why2_title}</h3>
                <p className="mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why2_text}</p>
              </div>
              <div className="rounded-3xl rounded-ee-[3.5rem] border-2 border-dashed border-primary-700/40 bg-accent-100 p-7 sm:p-8">
                <h3 className="break-words font-display text-2xl font-semibold leading-snug text-balance">{w.why3_title}</h3>
                <p className="mt-3 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
