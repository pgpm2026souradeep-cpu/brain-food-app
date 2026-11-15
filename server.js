const express = require("express");
const Parser = require("rss-parser");
const path = require("path");
const fs = require("fs");

const app = express();
const parser = new Parser({ timeout: 8000 });
const PORT = process.env.PORT || 3077;
const DATA_FILE = path.join(__dirname, "data", "state.json");

// ---- optional password gate (set APP_PASSWORD env var to require it) ----
const APP_PASSWORD = process.env.APP_PASSWORD || "";
if (APP_PASSWORD) {
  app.use((req, res, next) => {
    const header = req.headers.authorization || "";
    const [, encoded] = header.split(" ");
    const decoded = encoded ? Buffer.from(encoded, "base64").toString() : "";
    const [, pass] = decoded.split(":");
    if (pass === APP_PASSWORD) return next();
    res.set("WWW-Authenticate", 'Basic realm="Brain Food"');
    res.status(401).send("Password required.");
  });
}

app.use(express.json());

// ---- free, public RSS feeds. no login, no scraping of paid content ----
const FEEDS = [
  { cat: "World",     hue: 190, name: "BBC World",       url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { cat: "World",     hue: 190, name: "The Guardian",    url: "https://www.theguardian.com/world/rss" },
  { cat: "Tech",      hue: 205, name: "Ars Technica",    url: "https://feeds.arstechnica.com/arstechnica/index" },
  { cat: "Tech",      hue: 205, name: "Hacker News",     url: "https://hnrss.org/frontpage" },
  { cat: "Science",   hue: 160, name: "Quanta Magazine", url: "https://api.quantamagazine.org/feed/" },
  { cat: "Business",  hue: 80,  name: "NPR Business",    url: "https://feeds.npr.org/1006/rss.xml" },
  { cat: "History",   hue: 30,  name: "Smithsonian",     url: "https://www.smithsonianmag.com/rss/history/" },
  { cat: "Curiosity", hue: 280, name: "Aeon",             url: "https://aeon.co/feed.rss" }
];

// curated fallback prompts — used when a category has no usable live item that day
// (a feed failed, or all its items got used by an earlier slot)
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
    {t:"Read one article from MIT Technology Review's AI coverage on a recent development.", s:{n:"MIT Tech Review",u:"https://www.technologyreview.com/topic/artificial-intelligence/"}},
    {t:"Pick one AI concept (transformers, reinforcement learning, diffusion models) and read its overview.", s:{n:"Wikipedia",u:"https://en.wikipedia.org"}},
    {t:"Read one issue of The Batch — AI news explained in plain language.", s:{n:"The Batch",u:"https://www.deeplearning.ai/the-batch/"}}
  ]},
  Science:   {hue:160, items:[
    {t:"Read one feature from Quanta Magazine on a recent discovery.", s:{n:"Quanta Magazine",u:"https://www.quantamagazine.org"}},
    {t:"Pick any Nobel Prize winner and read what they actually discovered.", s:{n:"Wikipedia",u:"https://en.wikipedia.org/wiki/List_of_Nobel_laureates"}}
  ]},
  Medical:   {hue:345, items:[
    {t:"Read one STAT News piece on a recent medical breakthrough or health policy fight.", s:{n:"STAT News",u:"https://www.statnews.com"}},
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
    {t:"Read one article from The Economist's Finance & Economics section.", s:{n:"The Economist",u:"https://www.economist.com/finance-and-economics"}},
    {t:"Read about one company's business model that surprised you the first time you learned it.", s:{n:"The Economist",u:"https://www.economist.com/business"}}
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
    {t:"Read one Aeon essay on a big idea in philosophy or culture.", s:{n:"Aeon",u:"https://aeon.co"}},
    {t:"Check Wikipedia's current-events portal and read into one story properly.", s:{n:"Wikipedia — Current events",u:"https://en.wikipedia.org/wiki/Portal:Current_events"}}
  ]}
};
const ALL_CATEGORIES = Object.keys(FALLBACK);
const PICK_COUNT = 6;

let headlineCache = { fetchedAt: null, items: [] };

async function fetchAll() {
  const results = await Promise.allSettled(
    FEEDS.map(async (f) => {
      const feed = await parser.parseURL(f.url);
      return (feed.items || []).slice(0, 5).map((it) => ({
        cat: f.cat,
        hue: f.hue,
        source: f.name,
        title: (it.title || "").trim(),
        link: it.link || "",
        published: it.isoDate || it.pubDate || null
      }));
    })
  );
  const items = [];
  results.forEach((r) => { if (r.status === "fulfilled") items.push(...r.value); });
  items.sort((a, b) => new Date(b.published || 0) - new Date(a.published || 0));
  headlineCache = { fetchedAt: new Date().toISOString(), items, failed: results.filter(r => r.status === "rejected").length };
  todayListCache = null; // invalidate so it's rebuilt with fresh headlines
  console.log(`[brain-food] refreshed headlines: ${items.length} items, ${headlineCache.failed} feeds failed, at ${headlineCache.fetchedAt}`);
}
fetchAll().catch((e) => console.error("initial fetch failed", e));
setInterval(() => fetchAll().catch((e) => console.error("refresh failed", e)), 20 * 60 * 1000);

// ---- deterministic daily pick, mixing live headlines with curated fallbacks ----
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
function todayKey() {
  const d = new Date();
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

let todayListCache = null;
let todayListCacheKey = null;

function buildTodayList() {
  const key = todayKey();
  if (todayListCache && todayListCacheKey === key) return todayListCache;

  const seed = hashStr(key);
  const rand = mulberry32(seed);
  const categories = seededShuffle(ALL_CATEGORIES, rand).slice(0, PICK_COUNT);

  const usedHeadlineLinks = new Set();
  const picks = categories.map((cat, i) => {
    const liveForCat = seededShuffle(
      headlineCache.items.filter((it) => it.cat === cat && !usedHeadlineLinks.has(it.link)),
      rand
    );
    if (liveForCat.length > 0) {
      const it = liveForCat[0];
      usedHeadlineLinks.add(it.link);
      return {
        id: "live_" + i + "_" + hashStr(it.link).toString(36),
        cat, hue: it.hue,
        text: "Read: “" + it.title + "”",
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

  todayListCache = { date: key, items: picks, fetchedAt: headlineCache.fetchedAt };
  todayListCacheKey = key;
  return todayListCache;
}

app.get("/api/today", (req, res) => {
  res.json(buildTodayList());
});

app.get("/api/headlines", (req, res) => {
  res.json(headlineCache);
});

app.post("/api/refresh", async (req, res) => {
  try {
    await fetchAll();
    res.json({ ok: true, fetchedAt: headlineCache.fetchedAt, today: buildTodayList() });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

// ---- tiny server-side state store, so your checklist/book follow you across devices ----
function readState() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch (e) { return null; }
}
function writeState(s) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(s, null, 2));
}

app.get("/api/state", (req, res) => {
  res.json(readState() || null);
});
app.post("/api/state", (req, res) => {
  try {
    writeState(req.body || {});
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.listen(PORT, () => {
  console.log(`Brain Food running at http://localhost:${PORT}`);
  if (!APP_PASSWORD) console.log("No APP_PASSWORD set — fine for local use, set one before deploying publicly.");
});
