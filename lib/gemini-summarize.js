// Optional enrichment step: turns each headline's title + RSS teaser (or,
// where possible, the real free article text) into a short Gemini-written
// summary. Skipped entirely if no GEMINI_API_KEY is set — the app works
// fine without it, just with plainer RSS teasers instead.
//
// Only ever touches URLs that already passed the paywall filter in
// lib/content.js, so this never reads or summarizes paid content.

const GEMINI_MODEL = "gemini-flash-latest";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const FETCH_TIMEOUT_MS = 9000;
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
    const html = await res.text();
    const text = stripHtml(html);
    return text.slice(0, MAX_ARTICLE_CHARS);
  } catch (e) {
    return null;
  }
}

async function askGemini(apiKey, title, articleText) {
  const prompt =
    "Summarize this news article in 2-3 plain, specific sentences for someone who wants a quick " +
    "talking point for a conversation or interview. No preamble, no \"this article discusses\", " +
    "just the substance.\n\n" +
    "Title: " + title + "\n\n" +
    "Article text: " + (articleText || "(not available — use the title alone)");

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 200, temperature: 0.3 }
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
    throw new Error("Gemini API error " + res.status + " — " + bodyText.slice(0, 300));
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned no text");
  return text.trim();
}

// Mutates nothing; returns { items, cache } with item.summary upgraded where possible.
async function enrichWithAiSummaries(items, { apiKey, cache, maxNew }) {
  if (!apiKey) return { items, cache: cache || {}, used: 0 };

  const nextCache = { ...(cache || {}) };
  let used = 0;

  const outItems = [];
  for (const it of items) {
    if (!it.link) { outItems.push(it); continue; }

    if (nextCache[it.link]) {
      outItems.push({ ...it, summary: nextCache[it.link].summary, aiSummary: true });
      continue;
    }

    if (used >= maxNew) {
      outItems.push(it); // leave as RSS teaser for this run; picked up next run
      continue;
    }
    used++; // counts the attempt, not just successes, so a bad key can't blow the budget

    try {
      const articleText = await fetchArticleText(it.link);
      const summary = await askGemini(apiKey, it.title, articleText);
      nextCache[it.link] = { summary, cachedAt: new Date().toISOString() };
      outItems.push({ ...it, summary, aiSummary: true });
    } catch (e) {
      console.error(`[gemini] summarize failed for ${it.link}: ${e.message}`);
      outItems.push(it); // fall back to existing RSS teaser
    }
  }

  // trim cache so it doesn't grow forever — keep the 500 most recent
  const entries = Object.entries(nextCache).sort((a, b) => new Date(b[1].cachedAt) - new Date(a[1].cachedAt));
  const trimmedCache = Object.fromEntries(entries.slice(0, 500));

  return { items: outItems, cache: trimmedCache, used };
}

module.exports = { enrichWithAiSummaries };
