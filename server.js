const express = require("express");
const Parser = require("rss-parser");
const path = require("path");
const fs = require("fs");
const content = require("./lib/content");
const { enrichWithAiSummaries } = require("./lib/gemini-summarize");

// loads a local, gitignored .env file (KEY=value per line) if present, without
// pulling in a dependency — lets you set GEMINI_API_KEY for the local app
// without ever typing it into chat or committing it
function loadDotEnv() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, ".env"), "utf8");
    raw.split("\n").forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return;
      const eq = trimmed.indexOf("=");
      if (eq === -1) return;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (key && !(key in process.env)) process.env[key] = value;
    });
  } catch (e) { /* no .env file — fine, everything stays optional */ }
}
loadDotEnv();

const app = express();
const PORT = process.env.PORT || 3077;
const DATA_FILE = path.join(__dirname, "data", "state.json");
const SUMMARY_CACHE_FILE = path.join(__dirname, "data", "summary-cache.json");
const RAW_GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_API_KEY = RAW_GEMINI_KEY === "paste_your_key_here" ? "" : RAW_GEMINI_KEY;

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

let headlineCache = { fetchedAt: null, items: [] };
let todayListCache = null;

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return null; }
}

async function refreshHeadlines() {
  const fetched = await content.fetchHeadlines(Parser);
  const summaryCache = readJson(SUMMARY_CACHE_FILE) || {};
  const { items, cache: nextCache, attempted, succeeded } = await enrichWithAiSummaries(fetched.items, {
    apiKey: GEMINI_API_KEY,
    cache: summaryCache,
    maxNew: 5
  });
  fetched.items = items;
  if (GEMINI_API_KEY) {
    fs.mkdirSync(path.dirname(SUMMARY_CACHE_FILE), { recursive: true });
    fs.writeFileSync(SUMMARY_CACHE_FILE, JSON.stringify(nextCache, null, 2));
  }
  headlineCache = fetched;
  todayListCache = null; // invalidate so it's rebuilt with fresh headlines
  console.log(`[brain-food] refreshed headlines: ${headlineCache.items.length} items, ${headlineCache.failed} feeds failed` + (GEMINI_API_KEY ? `, ${succeeded}/${attempted} new AI summaries` : "") + `, at ${headlineCache.fetchedAt}`);
}
refreshHeadlines().catch((e) => console.error("initial fetch failed", e));
setInterval(() => refreshHeadlines().catch((e) => console.error("refresh failed", e)), 20 * 60 * 1000);

function getTodayList() {
  const key = content.todayKey();
  if (todayListCache && todayListCache.date === key) return todayListCache;
  todayListCache = { ...content.buildTodayList(headlineCache.items), fetchedAt: headlineCache.fetchedAt };
  return todayListCache;
}

app.get("/api/today", (req, res) => res.json(getTodayList()));
app.get("/api/headlines", (req, res) => res.json(headlineCache));

app.post("/api/refresh", async (req, res) => {
  try {
    await refreshHeadlines();
    res.json({ ok: true, fetchedAt: headlineCache.fetchedAt, today: getTodayList() });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

// ---- tiny server-side state store, so your checklist/book follow you across devices ----
function writeState(s) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(s, null, 2));
}

app.get("/api/state", (req, res) => res.json(readJson(DATA_FILE)));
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
