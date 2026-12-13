// Only client-supplied dates become real entries. Keep spelling and local
// times intact without assuming a time zone or interpreting ambiguous dates.
export interface Schedule {
  title: string;
  dates: string[];
  sample: boolean;
}

const month = /(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?/.source;
const day = /(?:3[01]|[12]\d|0?[1-9])(?:st|nd|rd|th)?/.source;
const weekday = /(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\.?/.source;
const named = '(?:'+month+' +'+day+'(?:(?:,? +(?:and |& )?|[-–])'+day+'\\b)*|'+day+' +'+month+')(?:,? +\\d{4})?';
const numeric = /(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/.source;
const clock = /(?:\d{1,2}(?::\d{2})? *(?:am|pm)|\d{1,2}:\d{2})/.source;
const time = /(?:\d{1,2}(?::\d{2})? *(?:am|pm)? *(?:to|[-–]) *)?/.source + clock;
const dates = new RegExp('\\b(?:(?:'+weekday+',? +)?(?:'+named+'|'+numeric+')|(?:every +)?'+weekday+'s?(?= +(?:at |from )?\\d))\\b(?:[, ·]+(?:at |from )?'+time+'\\b)?', 'gi');

export function scheduleFor(brief: string, edit: string, previous?: Schedule): Schedule | undefined {
  const text = brief+" "+edit;
  const workshop = /\bworkshops?\b/i.test(text);
  const classes = /\b(?:class(?:es)?|lessons?|courses?)\b/i.test(text);
  if (!previous && !workshop && !classes && !/\b(?:events?|sessions?|concerts?|meetups?|tours?|performances?)\b/i.test(text)) return;
  if (/\b(?:no|hide|remove|omit) (?:the )?(?:dates|schedule|calendar)\b/i.test(edit || brief)) return;
  const updated = edit.match(dates);
  if (previous && !updated) return previous;
  const supplied = updated || brief.match(dates);
  if (!supplied && !/\b(?:dates|schedule|calendar|next sessions?|upcoming events?)\b/i.test(text)) return;
  const title = workshop ? "Workshops" : classes ? "Classes" : "Events";
  const period = /\b(evening|morning|afternoon)\b/i.exec(text)?.[1].toLowerCase();
  return {
    title:period ? period[0].toUpperCase() + period.slice(1) + " " + title.toLowerCase() : title,
    sample:!supplied,
    dates:supplied ? [...new Set(supplied)] : ["April 8", "April 15", "April 22"],
  };
}

export const dateAction = /\b(?:dates?|calendar|schedules?|next sessions?|upcoming events?|times?|availability)\b/i;
export const bookingAction = /\b(?:book|reserve|enroll|register|tickets?|sign up|rsvp)\b/i;
const timingClaim = new RegExp('\\b(?:'+clock+'|'+weekday+'s?|every (?:week|day)|sold out|(?:seats?|spots?|tickets?) (?:left|available)|booking confirmed)\\b', 'i');

// Avoid contradicting the schedule with guessed dates or availability.
export function scheduleClaim(text:string) {
  return timingClaim.test(text) || Boolean(text.match(dates));
}
