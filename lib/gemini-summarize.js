// Optional enrichment step: turns each headline's title + RSS teaser (or,
// where possible, the real free article text) into a short Gemini-written
// summary. Skipped entirely if no GEMINI_API_KEY is set — the app works
// fine without it, just with plainer RSS teasers instead.
//
// Only ever touches URLs that already passed the paywall filter in
// lib/content.js, so this never reads or summarizes paid content.

const GEMINI_MODEL = "gemini-flash-latest";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const FETCH_TIMEOUT_MS = 12000;
const MAX_ARTICLE_CHARS = 6000;
const USER_AGENT = "BrainFoodApp/1.0 (personal reading-list app; +https://github.com/)";

function stripHtml(s) {
  return (s || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&#8220;|&ldquo;/g, "“")
    .replace(/&#8221;|&rdquo;/g, "”")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout(promise, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await promise(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchArticleText(link) {
  try {
    const res = await withTimeout(
      (signal) => fetch(link, { signal, headers: { "User-Agent": USER_AGENT } }),
      FETCH_TIMEOUT_MS
    );
    if (!res.ok) return null;
    // cap BEFORE the regex cleanup below — a full modern news page can be several MB,
    // and running several global regexes over that synchronously can freeze the whole
    // Node process (it's single-threaded) for seconds at a time. The article's lead
    // text is always near the top, so trimming the raw HTML first loses nothing useful.
    const html = (await res.text()).slice(0, 60000);
    const text = stripHtml(html);
    return text.slice(0, MAX_ARTICLE_CHARS);
  } catch (e) {
    return null;
  }
}

async function askGemini(apiKey, title, articleText) {
  const prompt =
    "Summarize this news article in 4-5 plain, specific sentences for someone who wants to actually " +
    "understand the incident, not just recognize the headline. Cover what happened, who is involved, " +
    "and any concrete numbers, dates, or locations in the source text. No preamble, no \"this article " +
    "discusses\", just the substance, as if explaining it to a friend who asks \"what's that about?\"\n\n" +
    "Title: " + title + "\n\n" +
    "Article text: " + (articleText || "(not available — use the title alone)");

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 320, temperature: 0.3 }
  };

  const res = await withTimeout(
    (signal) =>
      fetch(`${GEMINI_URL}?key=${apiKey}`, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }),
    FETCH_TIMEOUT_MS
  );
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    const err = new Error("Gemini API error " + res.status + " — " + bodyText.slice(0, 300));
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned no text");
  return text.trim();
}

// Free-tier Gemini keys are rate-limited per minute; one retry with backoff
// absorbs transient 429 (rate limit) / 503 (overloaded) responses.
async function askGeminiWithRetry(apiKey, title, articleText) {
  try {
    return await askGemini(apiKey, title, articleText);
  } catch (e) {
    if (e.status === 429 || e.status === 503) {
      await sleep(8000);
      return askGemini(apiKey, title, articleText);
    }
    throw e;
  }
}

// Free tier keys allow roughly 10-15 requests/minute; spacing calls out
// keeps us comfortably under that instead of bursting and tripping 429s.
const MIN_GAP_MS = 6500;

// Mutates nothing; returns { items, cache } with item.summary upgraded where possible.
async function enrichWithAiSummaries(items, { apiKey, cache, maxNew }) {
  if (!apiKey) return { items, cache: cache || {}, attempted: 0, succeeded: 0 };

  const nextCache = { ...(cache || {}) };
  let attempted = 0;
  let succeeded = 0;

  const outItems = [];
  let quotaExhausted = false;
  for (const it of items) {
    if (!it.link) { outItems.push(it); continue; }

    if (nextCache[it.link]) {
      outItems.push({ ...it, summary: nextCache[it.link].summary, aiSummary: true });
      continue;
    }

    if (attempted >= maxNew || quotaExhausted) {
      outItems.push(it); // leave as RSS teaser for this run; picked up next run
      continue;
    }
    if (attempted > 0) await sleep(MIN_GAP_MS); // throttle to respect per-minute quota
    attempted++;

    try {
      const articleText = await fetchArticleText(it.link);
      const summary = await askGeminiWithRetry(apiKey, it.title, articleText);
      nextCache[it.link] = { summary, cachedAt: new Date().toISOString() };
      outItems.push({ ...it, summary, aiSummary: true });
      succeeded++;
    } catch (e) {
      console.error(`[gemini] summarize failed for ${it.link}: ${e.message}`);
      outItems.push(it); // fall back to existing RSS teaser
      // a 429 that survived the retry means the day's quota is likely gone —
      // stop burning remaining attempts (and the user's log) on certain failures
      if (e.status === 429) quotaExhausted = true;
    }
  }

  // trim cache so it doesn't grow forever — keep the 500 most recent
  const entries = Object.entries(nextCache).sort((a, b) => new Date(b[1].cachedAt) - new Date(a[1].cachedAt));
  const trimmedCache = Object.fromEntries(entries.slice(0, 500));

  return { items: outItems, cache: trimmedCache, attempted, succeeded };
}

module.exports = { enrichWithAiSummaries };
