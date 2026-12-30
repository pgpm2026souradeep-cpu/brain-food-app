// Shared between the local server (server.js) and the GitHub Pages build
// script (scripts/build-today.js), so both produce identical results.

// Free, public RSS feeds. No login, no scraping of paid content.
const FEEDS = [
  { cat: "World",     hue: 190, name: "BBC World",       url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { cat: "World",     hue: 190, name: "The Guardian",    url: "https://www.theguardian.com/world/rss" },
  { cat: "Tech",      hue: 205, name: "Ars Technica",    url: "https://feeds.arstechnica.com/arstechnica/index" },
  { cat: "Tech",      hue: 205, name: "Hacker News",     url: "https://hnrss.org/frontpage", skipSummary: true },
  { cat: "Science",   hue: 160, name: "Quanta Magazine", url: "https://api.quantamagazine.org/feed/" },
  { cat: "Business",  hue: 80,  name: "NPR Business",    url: "https://feeds.npr.org/1006/rss.xml" },
  { cat: "History",   hue: 30,  name: "Smithsonian",     url: "https://www.smithsonianmag.com/rss/history/" },
  { cat: "Curiosity", hue: 280, name: "Aeon",             url: "https://aeon.co/feed.rss" },
  { cat: "AI",        hue: 265, name: "Google AI Blog",   url: "https://blog.google/technology/ai/rss/" },
  { cat: "AI",        hue: 265, name: "AWS Machine Learning", url: "https://aws.amazon.com/blogs/machine-learning/feed/" }
];

// curated fallback prompts — used when a category has no usable live item that day.
// Every source here is free to read in full, no paywall or metered limit.
const FALLBACK = {
  World:     {hue:190, items:[
    {t:"Read one BBC World piece on a story you've only seen headlines about.", s:{n:"BBC World",u:"https://www.bbc.com/news/world"}},
    {t:"Read one Guardian World feature and form your own view on it.", s:{n:"The Guardian",u:"https://www.theguardian.com/world"}}
  ]},
  Tech:      {hue:205, items:[
    {t:"Read one deep-dive on Ars Technica about a topic you don't fully understand yet.", s:{n:"Ars Technica",u:"https://arstechnica.com"}},
    {t:"Look up one tech term you keep hearing but never checked — read its Wikipedia lead.", s:{n:"Wikipedia",u:"https://en.wikipedia.org"}}
  ]},
  AI:        {hue:265, items:[
    {t:"Read one issue of The Batch — AI news explained in plain language, fully free.", s:{n:"The Batch",u:"https://www.deeplearning.ai/the-batch/"}},
    {t:"Pick one AI concept (transformers, reinforcement learning, diffusion models) and read its overview.", s:{n:"Wikipedia",u:"https://en.wikipedia.org"}},
    {t:"Read one Ars Technica piece tagged AI.", s:{n:"Ars Technica",u:"https://arstechnica.com/ai/"}},
    {t:"Read how one specific industry — healthcare, finance, retail, manufacturing — is actually deploying AI right now, not just hype.", s:{n:"McKinsey on AI",u:"https://www.mckinsey.com/capabilities/quantumblack/our-insights"}},
    {t:"Read a fresh research/industry note on where enterprise AI adoption is heading this year.", s:{n:"Stanford HAI AI Index",u:"https://aiindex.stanford.edu"}}
  ]},
  Science:   {hue:160, items:[
    {t:"Read one feature from Quanta Magazine on a recent discovery — nonprofit, always free.", s:{n:"Quanta Magazine",u:"https://www.quantamagazine.org"}},
    {t:"Pick any Nobel Prize winner and read what they actually discovered.", s:{n:"Wikipedia",u:"https://en.wikipedia.org/wiki/List_of_Nobel_laureates"}}
  ]},
  Medical:   {hue:345, items:[
    {t:"Read one current public-health brief.", s:{n:"NIH News",u:"https://www.nih.gov/news-events"}},
    {t:"Read about one disease you know by name but not by mechanism.", s:{n:"Wikipedia",u:"https://en.wikipedia.org"}}
  ]},
  History:   {hue:30, items:[
    {t:"Read about one event that happened on today's actual date in history.", s:{n:"Wikipedia — On this day",u:"https://en.wikipedia.org/wiki/Main_Page"}},
    {t:"Pick a historical figure whose name you know but not the story, and read their biography.", s:{n:"Wikipedia",u:"https://en.wikipedia.org"}}
  ]},
  Geography: {hue:150, items:[
    {t:"Pick a country you know almost nothing about and read its Wikipedia overview.", s:{n:"Wikipedia",u:"https://en.wikipedia.org"}},
    {t:"Read one National Geographic feature on a place or natural phenomenon.", s:{n:"Nat Geo",u:"https://www.nationalgeographic.com"}}
  ]},
  Business:  {hue:80, items:[
    {t:"Read one NPR Business piece on a current economic story.", s:{n:"NPR Business",u:"https://www.npr.org/sections/business/"}},
    {t:"Pick one everyday economic idea (inflation, interest rates, GDP) and read it with real examples.", s:{n:"Investopedia",u:"https://www.investopedia.com"}}
  ]},
  Movies:    {hue:5, items:[
    {t:"Read one in-depth review of a classic film you haven't seen.", s:{n:"RogerEbert.com",u:"https://www.rogerebert.com"}},
    {t:"Learn one director's signature style and why critics keep talking about it.", s:{n:"RogerEbert.com",u:"https://www.rogerebert.com"}}
  ]},
  Sports:    {hue:220, items:[
    {t:"Read one feature on a current storyline in a sport you actually follow.", s:{n:"ESPN",u:"https://www.espn.com"}},
    {t:"Read about a legendary rivalry or record in sports history.", s:{n:"ESPN",u:"https://www.espn.com"}}
  ]},
  Curiosity: {hue:280, items:[
    {t:"Read one Aeon essay on a big idea in philosophy or culture — nonprofit, always free.", s:{n:"Aeon",u:"https://aeon.co"}},
    {t:"Check Wikipedia's current-events portal and read into one story properly.", s:{n:"Wikipedia — Current events",u:"https://en.wikipedia.org/wiki/Portal:Current_events"}}
  ]}
};
const ALL_CATEGORIES = Object.keys(FALLBACK);
const PICK_COUNT = 6;

// hosts with a paywall or hard metered limit — live headlines linking here get dropped,
// even if their RSS feed teaser is free to read
const PAYWALL_DOMAINS = [
  "nytimes.com", "wsj.com", "bloomberg.com", "ft.com", "economist.com",
  "washingtonpost.com", "newyorker.com", "technologyreview.com", "wired.com",
  "thetimes.co.uk", "telegraph.co.uk", "businessinsider.com", "theatlantic.com",
  "statnews.com", "forbes.com", "hbr.org", "seekingalpha.com", "barrons.com"
];
function isPaywalled(link) {
  try {
    const host = new URL(link).hostname.replace(/^www\./, "");
    return PAYWALL_DOMAINS.some((d) => host === d || host.endsWith("." + d));
  } catch (e) {
    return false;
  }
}
function stripHtml(s) {
  return (s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&#8220;|&ldquo;/g, "“")
    .replace(/&#8221;|&rdquo;/g, "”")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
function summarize(s, max) {
  const clean = stripHtml(s);
  if (clean.length <= max) return clean;
  return clean.slice(0, max).replace(/\s+\S*$/, "") + "…";
}
// picks whichever candidate RSS field has the most actual text, stripped of HTML —
// feeds vary in which of content/summary/contentSnippet carries the fuller body
function longestOf() {
  let best = "";
  for (const s of arguments) {
    const clean = stripHtml(s || "");
    if (clean.length > best.length) best = clean;
  }
  return best;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seededShuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function todayKey(d) {
  d = d || new Date();
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

async function fetchHeadlines(Parser) {
  const parser = new Parser({ timeout: 8000 });
  const results = await Promise.allSettled(
    FEEDS.map(async (f) => {
      const feed = await parser.parseURL(f.url);
      return (feed.items || [])
        .filter((it) => it.link && !isPaywalled(it.link))
        .slice(0, 5)
        .map((it) => ({
          cat: f.cat,
          hue: f.hue,
          source: f.name,
          title: stripHtml(it.title || ""),
          link: it.link || "",
          summary: f.skipSummary ? "" : summarize(longestOf(it.content, it.summary, it.contentSnippet), 420),
          published: it.isoDate || it.pubDate || null
        }));
    })
  );
  const items = [];
  results.forEach((r) => { if (r.status === "fulfilled") items.push(...r.value); });
  items.sort((a, b) => new Date(b.published || 0) - new Date(a.published || 0));
  return { fetchedAt: new Date().toISOString(), items, failed: results.filter((r) => r.status === "rejected").length };
}

// builds today's mixed list; deterministic per calendar day given the same headline pool
function buildTodayList(headlineItems) {
  const key = todayKey();
  const seed = hashStr(key);
  const rand = mulberry32(seed);
  const categories = seededShuffle(ALL_CATEGORIES, rand).slice(0, PICK_COUNT);

  const usedHeadlineLinks = new Set();
  const items = categories.map((cat, i) => {
    const liveForCat = seededShuffle(
      headlineItems.filter((it) => it.cat === cat && !usedHeadlineLinks.has(it.link)),
      rand
    );
    if (liveForCat.length > 0) {
      const it = liveForCat[0];
      usedHeadlineLinks.add(it.link);
      return {
        id: "live_" + i + "_" + hashStr(it.link).toString(36),
        cat, hue: it.hue,
        text: "Read: “" + it.title + "”",
        summary: it.summary || "",
        aiSummary: !!it.aiSummary,
        source: { n: it.source, u: it.link },
        isLive: true
      };
    }
    const fb = FALLBACK[cat];
    const fbItem = seededShuffle(fb.items, rand)[0];
    return {
      id: "fb_" + i + "_" + hashStr(cat + fbItem.t).toString(36),
      cat, hue: fb.hue,
      text: fbItem.t,
      source: fbItem.s,
      isLive: false
    };
  });

  return { date: key, items };
}

module.exports = { FEEDS, FALLBACK, ALL_CATEGORIES, PICK_COUNT, hashStr, mulberry32, seededShuffle, todayKey, fetchHeadlines, buildTodayList };
