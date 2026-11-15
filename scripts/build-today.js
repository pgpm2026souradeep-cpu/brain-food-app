// Run by .github/workflows/update-headlines.yml on a schedule.
// Fetches live headlines and writes static JSON for GitHub Pages to serve.
// Keeps today's chosen picks stable across re-runs on the same calendar day,
// even as the underlying headline list keeps changing throughout the day.

const fs = require("fs");
const path = require("path");
const Parser = require("rss-parser");
const content = require("../lib/content");
const { enrichWithAiSummaries } = require("../lib/gemini-summarize");

const OUT_DIR = path.join(__dirname, "..", "docs", "data");
const HEADLINES_FILE = path.join(OUT_DIR, "headlines.json");
const TODAY_FILE = path.join(OUT_DIR, "today.json");
const CACHE_FILE = path.join(OUT_DIR, "summary-cache.json");

const MAX_NEW_AI_SUMMARIES_PER_RUN = 12; // keeps API usage bounded even on busy refreshes

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return null; }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const headlines = await content.fetchHeadlines(Parser);

  const apiKey = process.env.GEMINI_API_KEY || "";
  const cache = readJson(CACHE_FILE) || {};
  const { items: enrichedItems, cache: nextCache, attempted, succeeded } = await enrichWithAiSummaries(headlines.items, {
    apiKey,
    cache,
    maxNew: MAX_NEW_AI_SUMMARIES_PER_RUN
  });
  headlines.items = enrichedItems;

  // always written (even empty) so the path exists for git to add in the workflow
  fs.writeFileSync(CACHE_FILE, JSON.stringify(nextCache, null, 2));
  if (apiKey) {
    console.log(`gemini: ${succeeded}/${attempted} new summaries succeeded, ${Object.keys(nextCache).length} cached total`);
  } else {
    console.log("gemini: no GEMINI_API_KEY set, using RSS teasers only");
  }

  fs.writeFileSync(HEADLINES_FILE, JSON.stringify(headlines, null, 2));
  console.log(`headlines: ${headlines.items.length} items, ${headlines.failed} feed(s) failed`);

  const key = content.todayKey();
  const existing = readJson(TODAY_FILE);
  if (existing && existing.date === key) {
    console.log(`today.json already set for ${key}, leaving picks unchanged`);
  } else {
    const today = { ...content.buildTodayList(headlines.items), fetchedAt: headlines.fetchedAt };
    fs.writeFileSync(TODAY_FILE, JSON.stringify(today, null, 2));
    console.log(`today.json rebuilt for ${key}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
