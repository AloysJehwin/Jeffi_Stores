// label: Questions as a printed question and answer set in two columns, every answer open
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="bg-surface py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="max-w-3xl">
              <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl text-balance">{w.questions_title}</h2>
              {w.questions_lead && <p className="mt-4 max-w-prose text-base leading-relaxed text-secondary-900/90 md:text-lg text-pretty">{w.questions_lead}</p>}
            </header>
            <Faqs className="mt-10 columns-1 gap-x-12 md:mt-14 md:has-[>:nth-child(2)]:columns-2 md:[column-rule:1px_solid]">
              {f => (
                <div className="mb-8 break-inside-avoid border-t border-secondary-900 pt-5">
                  <h3 className="break-words font-display text-xl font-semibold leading-snug text-primary-700 sm:text-2xl text-balance">{f.question}</h3>
                  <p className="mt-3 max-w-prose whitespace-pre-line break-words text-base leading-relaxed text-pretty">{f.answer}</p>
                </div>
              )}
            </Faqs>
          </div>
        </section>
      )}
    </Words>
  )
}
