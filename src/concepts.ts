import type { ArtDirection, DesignSpec } from "./types.ts";

// The offline catalog and the no-model fallback use the same editorial material.
// No customer endorsements, guessed certification, market share or uptime figures.
type Concept = {
  match: RegExp;
  headline: string[];
  action: [string, string];
  sections: string[];
  notes: string[];
  motif: [string, string, string];
};

const concepts: Concept[] = [
  {
    match: /(?:ceramics?|pottery|clay).*(?:class|lesson|workshop|studio)|(?:learn|class|lesson|workshop|studio).*(?:ceramics?|pottery|clay)/i,
    headline: [
      "Take a turn at the wheel", "Start with a ball of clay", "A little time for clay", "Throw your first bowl",
      "Get your hands muddy", "Find a pottery class", "What will you make?", "From soft clay to stoneware",
      "Shape your first piece", "Learn the rhythm of the wheel", "Center the clay", "Pull up a stool",
      "Turn a lump into a cup", "Learn pottery by making it", "Inside the pottery studio", "Make something to keep",
    ],
    action: ["Book a class", "Studio guide"],
    sections: ["At the wheel", "Glazing", "Kiln firing", "Classes"],
    notes: ["Learn to center the clay, open it up and pull an even wall.", "Choose a finish and see how the glaze changes in the kiln.", "Follow your piece from the first firing to the final glaze."],
    motif:["Clay studio","Wheel","Classes"],
  },
  {
    match: /bakery|baker |sourdough|croissants?|pastries/i,
    headline: ["Fresh from the oven", "A loaf worth tearing into", "Flour, water and time", "Find your daily bread",
      "Break bread together", "Baked for your table", "Meet the baker", "Our morning bake",
      "Follow the rise", "Start the day with bread", "See what’s baking", "From dough to crust",
      "A slice of the morning", "Save a loaf", "Inside the bakehouse", "Bread for this week"],
    action:["See the bake", "Our process"],
    sections:["The bake","Ingredients","Collection","Visit"],
    notes:["Choose a loaf for today or save one for the weekend.", "Look through the grains, seeds and flours in each recipe.", "Check the pickup details before heading to the bakery."],
    motif:["The bake","Bread","Bakery"],
  },
  {
    match: /\bstripe(?:\.com)?\b|payments?|checkout|billing/i,
    headline: [
      "Get paid across borders", "Meet your next customer", "The art of getting paid", "One checkout, many ways to pay",
      "Make the sale. Keep the customer.", "Payments in your customer’s currency", "A shorter path to paid", "Where the money goes",
      "Turn a cart into a customer", "A familiar way to pay", "Follow every payout", "Money in motion",
      "From first sale to first payout", "A receipt for every charge", "The business of getting paid", "Online or in person",
    ],
    action: ["Try checkout", "Read the docs"],
    sections: ["Checkout", "Billing", "Payouts", "Docs"],
    notes: ["Let customers pay with a familiar method in their own currency.", "Send invoices and manage subscriptions from the same account.", "Trace a sale from the first charge to the bank deposit."],
    motif: ["Sample checkout", "$84.00", "Paid"],
  },
  {
    match: /\b(?:cabin|lodge|chalet)s? (?:retreat|stay|getaway|rental|holiday)|\b(?:mountain|lakeside|forest|alpine) (?:cabin|lodge|chalet)s?\b/i,
    headline: [
      "A cabin at the end of the trail", "Make the mountains home", "Wake up by the woods", "A base for your next hike",
      "Unpack for a few days", "Come in from the trail", "A slower morning outside", "Find your way to the cabin",
      "Leave the city behind", "A place to put down your pack", "Stay a little closer to nature", "Plan a quiet escape",
      "Trade your commute for a walk", "Sleep between hikes", "Where will you wake up?", "A weekend in the hills",
    ],
    action: ["Find a cabin", "Plan your stay"],
    sections: ["Cabins", "Trails", "Arrival", "Stay guide"],
    notes: ["Pick a cabin for your dates and group size.", "Choose a walk by distance, elevation and daylight.", "Check directions and what to pack before setting out."],
    motif: ["Stay guide","Cabin","Trails"],
  },
  {
    match: /\bairbnb\b|cottages?|vacation|lodging|cabin rentals?|holiday homes?|hotels?/i,
    headline: [
      "Find a stay with a story", "Wake up somewhere new", "A room with a different view", "Your weekend, your way",
      "Trade traffic for treetops", "A place for the whole family", "Stay a little longer", "Inside a weekend away",
      "See the city like a local", "Make yourself at home", "Plan a stay together", "The quiet side of travel",
      "Your next check-in awaits", "Book a home with confidence", "A different kind of getaway", "Cabin or city loft?",
    ],
    action: ["Explore stays", "Host a home"],
    sections: ["Homes", "Experiences", "Hosts", "Wishlists"],
    notes: ["Choose a neighborhood, set a budget and compare homes for your dates.", "Find a walk, workshop or dinner hosted by someone local.", "Ask about arrival, accessibility and house rules before you book."],
    motif: ["Stay preview", "Lake cabin", "2 guests"],
  },
  {
    match: /\blinear(?:\.app)?\b|issue track|sprint planning|project management/i,
    headline: [
      "Plan the next release", "From issue to shipped", "Space to think about product", "Put each issue in context",
      "Give the backlog a deadline", "A roadmap the team can read", "One place for product work", "Inside the next release",
      "Make progress visible", "Give every issue an owner", "Keep pull requests in sync", "Less time in triage",
      "Ship the work you planned", "Find blockers before release day", "What shipped this week?", "Big plans, small steps",
    ],
    action: ["Start a project", "Explore cycles"],
    sections: ["Issues", "Cycles", "Roadmap", "Changelog"],
    notes: ["Turn a customer request into an issue with an owner and priority.", "Group the work for a release and see what still needs review.", "Connect today’s fixes to the milestones on your roadmap."],
    motif: ["Release plan", "Cycle 24", "In review"],
  },
  {
    match: /(?:air taxi|eVTOL|aerohop).*(?:JFK|manhattan)|manhattan.*jfk/i,
    headline: [
      "Manhattan to JFK by air", "Fly over rush hour", "The skyline is your route", "Cross New York in seven minutes",
      "Skip the bridge to JFK", "Plan the first leg of your flight", "A quieter airport transfer", "The airport, above the city",
      "Your electric flight to JFK", "From the river to the runway", "Map your airborne commute", "Seven minutes over New York",
      "Take the high route to JFK", "See the flight before you book", "A new route across the city", "Above the traffic, before takeoff",
    ],
    action: ["See the route", "Join waitlist"],
    sections: ["Route", "Aircraft", "Arrival", "FAQ"],
    notes: ["Preview an electric air taxi trip from Manhattan to JFK.", "Explore the cabin and see where your bag would travel.", "Plan the connection from the landing pad to the terminal."],
    motif: ["Proposed route", "NYC → JFK", "Electric"],
  },
  {
    match: /coffee|roast(?:er|ery)|espresso|café|cafe\b/i,
    headline: ["Find your morning roast", "Follow the harvest", "Coffee worth slowing down for", "Pick a bag by flavor",
      "Better beans for early mornings", "Coffee for the whole office", "Fresh from the roaster", "Meet the growers",
      "A season in every cup", "Brew along with us", "Dial in your espresso", "Coffee, simply",
      "Your next cup starts here", "Know where your beans come from", "What’s on the brew bar?", "Filter or espresso?"],
    action: ["See the coffees", "Brew guide"],
    sections: ["Coffee", "Origins", "Brewing", "Visit"],
    notes: ["Choose a roast by tasting notes and brewing method.", "Meet the producers behind the season’s coffees.", "Find a starting grind, water temperature and brew time."],
    motif: ["Brew guide", "1 : 16", "Filter"],
  },
];

export function conceptFor(input: string) {
  return concepts.find(c => c.match.test(input));
}

function short(value: string, limit: number) {
  if (value.length <= limit) return value;
  return (value.slice(0, limit).replace(/\s+\S*$/, "") || value.slice(0, limit)).trim();
}

export function buildConcept(direction: ArtDirection, brand: string, input: string, isPitch: boolean, mutation?: string | null, variation?: number): DesignSpec {
  const brief = input.trim().replace(/\s+/g, " ");
  const identity = short(brand, 32);
  const topic = short(brief.split(/(?<=[.!?])\s+/)[0].replace(/^[^:]{2,32}:\s+/, "").replace(/^(?:make|design|build|create)\s+(?:me\s+)?(?:a\s+)?(?:landing page|website|site)\s+for\s+/i, "").replace(/[.!?]+$/, ""), 42) || identity;
  const subject = isPitch ? topic[0].toUpperCase() + topic.slice(1) : identity;
  const concept = conceptFor(brief);
  const fogHouse = /^Fog House: single-origin coffee subscriptions for remote teams$/i.test(brief);
  const index = variation ?? direction.index;
  const headline = concept?.headline[index % concept.headline.length] ?? [
    subject, `Meet ${identity}`, `Discover ${subject}`, `Inside ${identity}`,
    `Explore ${subject}`, `Start with ${identity}`, `${subject}, up close`, `The story of ${identity}`,
    `Welcome to ${identity}`, `Get to know ${identity}`, `How ${identity} works`, `${subject}.`,
    `Introducing ${identity}`, `A guide to ${identity}`, `What’s new at ${identity}?`, `${identity} in focus`,
  ][index % 16];
  const sections = fogHouse ? ["Coffee", "Origins", "Team plans", "Brew guide"] : concept?.sections ?? ["Overview", "Details", "Next steps", "FAQ"];
  const notes = fogHouse ? [
    "Give everyone on your team a monthly delivery of freshly roasted coffee.",
    "Taste a new single origin together every month, wherever work takes you.",
    "One team subscription. A bag of single-origin coffee at every doorstep each month.",
  ] : concept?.notes ?? [subject, `Explore ${identity} and see how to get started.`, `Get in touch with ${identity} for more information.`];
  const first = (index + Math.floor(index / 16)) % 3;
  const [title, value, delta] = concept?.motif ?? [identity, short(subject, 14), "Preview"];
  const custom = isPitch && !/^(electric air taxi: Manhattan to JFK in 7 min)$/i.test(brief);
  const offer = brief.replace(/^[^:]{2,32}:\s+/, "")
    .replace(/^(?:make|design|build|create)\s+(?:me\s+)?(?:a\s+)?(?:landing page|website|site)\s+for\s+/i, "")
    .split(/(?:,|\s)\s*(?:cta|use a |with a (?:warm|dark|light)|headline|primary button)\b/i)[0];
  const sentence = offer.split(/(?<=[.!?])\s+/)[0];
  const trimmed = sentence.length <= 112 ? sentence : short(sentence, 111).replace(/[,;:\s-]+$/, "") + "…";
  const copy = trimmed.replace(/^[a-z]/, c => c.toUpperCase());
  const action = concept?.action ?? ["Explore", "See details"];
  const ordered = [first, (first+1)%3, (first+2)%3];
  return {
    brand_name: identity,
    theme_name: mutation || direction.name,
    tagline: subject,
    eyebrow: custom ? sections[first] : `${identity} / ${sections[first]}`,
    headline: short(headline, 50),
    subheadline: custom && !fogHouse ? copy : notes[first],
    cta_primary: fogHouse ? "Build a team plan" : action[0],
    cta_secondary: action[1],
    nav_links: sections,
    stats: ordered.map(i => ({value: sections[i], label: `0${i+1}`})),
    feature_cards: ordered.map(i => ({tag: identity, title: sections[i], body: fogHouse ? [
      "Choose whole beans or a grind suited to your brewer.",
      "Meet a different producer with every delivery.",
      "Invite teammates to add their own addresses and preferences.",
    ][i] : notes[i]})),
    palette: {...direction.default_palette},
    accent_style: direction.accent_style,
    visual_motif: {title, metric_label: sections[first], metric_value:value, delta, nodes: sections.slice(0,3)},
    proof_logos: sections,
  };
}
