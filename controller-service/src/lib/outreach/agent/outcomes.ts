// What an outcome code says. Every agent and workflow names its own, so a code is read by the words in it.

const says = (words: string) => {
  const re = new RegExp(`(^|_)(${words})(_|$)`)
  return (outcome: string): boolean => re.test(outcome)
}

const refused = says('not_interested|declined|refused|rejected|no_longer_wanted|wrong_number|wrong_person|cancell?ed|opted_out|do_not_call')
/** A no, or not the person we meant: nobody rings them about it again. */
export const isNo = (outcome: string): boolean => outcome === 'no' || refused(outcome)

/** Nothing is settled yet: another try, another time. */
export const isNotNow = says('call_?back|later|not_now|busy|unreachable|no_answer|rescheduled?')

/** Something that has happened and stands, whatever they say next: a live site, an order, a rating, a complaint the team has to see. */
export const isFact = says('published|confirmed|booked|ordered|placed|purchased|bought|paid|delivered|received|rated|promoter|passive|detractor|complaint|unhappy|issue|problem|damaged|escalated|ticket|change_requested|refund_requested|return_requested|handed_off|resolved|not_serviceable')
