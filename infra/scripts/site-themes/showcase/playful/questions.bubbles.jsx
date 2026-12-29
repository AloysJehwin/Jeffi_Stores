// label: Questions in rounded bubbles that fold open, staggered like a chat
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-white px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row lg:gap-16">
            <div className="lg:w-[36%] lg:shrink-0">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.questions_title}</h2>
              <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.questions_lead}</p>
            </div>
            <Faqs className="flex min-w-0 flex-col gap-4 lg:flex-1">
              {(f, i) => (
                <details open={i === 0} className="group rounded-[2rem] bg-primary-50 transition open:bg-accent-100 md:odd:me-10 md:even:ms-10">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-6 py-4 font-display text-lg font-bold text-secondary-900 sm:px-7 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words">{f.question}</span>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary-700 shadow-md shadow-primary-900/10 transition group-open:rotate-45">
                      <Icon name="plus" size="sm" />
                    </span>
                  </summary>
                  <div className="px-6 pb-6 text-base leading-relaxed text-secondary-900/80 text-pretty sm:px-7">{f.answer}</div>
                </details>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
