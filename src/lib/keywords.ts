import { create, list, ops, update } from "./data";
import type { Intent, Keyword, Site } from "./types";
import { pathOfUrl, type SeoPage } from "./seo";

/* Search terms: what people want when they type them (intent), which page each belongs to, and where it ranks. */

export const INTENTS: Record<Intent, { label: string; hint: string; tone: "green" | "yellow" | "blue" | "gray"; page: string }> = {
  transactional: { label: "Transactional", hint: "Ready to buy or download", tone: "green", page: "Best for product and collection pages." },
  commercial: { label: "Commercial", hint: "Comparing before buying", tone: "yellow", page: "Best for collections, and posts that compare or review." },
  informational: { label: "Informational", hint: "Wants to learn something", tone: "blue", page: "Best for blog posts and guides." },
  navigational: { label: "Navigational", hint: "Looking for a certain brand or site", tone: "gray", page: "Best for your home page and contact page." },
};
export const INTENT_KEYS = Object.keys(INTENTS) as Intent[];

export const cleanKeyword = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 255);
/** Comma- or line-separated keywords as typed. */
export const splitKeywords = (s: string) => [...new Set(s.split(/[,\n]/).map(cleanKeyword).filter(Boolean))];
const words = (s: string) => ` ${s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/** Whether the text has the keyword as whole words. */
export const mentions = (text: string, keyword: string) => words(keyword).trim() !== "" && words(text).includes(words(keyword));

/** A search's likely intent from its wording. Used until real data says otherwise. */
export function guessIntent(keyword: string, brand = ""): Intent {
  const k = words(keyword), has = (re: RegExp) => re.test(k);
  if (has(/ (how|what|why|when|where|who|which|guide|tutorial|tips|ideas|learn|meaning|examples?|explained|make|fix|is|are|does|can) /)) return "informational";
  if (has(/ (best|top|review|reviews|vs|versus|compare|comparison|alternatives?|cheapest|similar) /)) return "commercial";
  if (has(/ (buy|price|prices|pricing|cost|cheap|deals?|discount|coupon|sale|order|shop|store|online|download|free|near me|for sale|shipping|subscription) /)) return "transactional";
  if (brand && (mentions(keyword, brand) || words(brand).replace(/ /g, "") === k.replace(/ /g, "")) || has(/ (login|sign in|contact|website|support) /)) return "navigational";
  return "commercial";
}

export interface Idea { keyword: string; intent: Intent; path?: string; volume?: number | null; difficulty?: number | null; cpc?: number | null; note?: string }

/** Starting points made from a page's own name. Only wording: nobody has checked whether people search for them. */
export function ideasFor(p: SeoPage): Idea[] {
  const name = cleanKeyword(p.kind === "home" ? p.site.name : p.title);
  if (!name || p.kind === "blog") return [];
  const make = (intent: Intent, ...list: string[]) => list.map((keyword): Idea => ({ keyword, intent, path: p.path }));
  if (p.kind === "home") return make("navigational", name, `${name} store`).concat(make("commercial", `${name} reviews`), make("transactional", `${name} discount code`));
  if (p.kind === "article") return make("informational", name, `${name} guide`, `${name} tips`, `${name} examples`);
  if (p.kind === "page") return make(guessIntent(name, p.site.name), name);
  return make("transactional", `buy ${name}`, `${name} price`).concat(make("commercial", `best ${name}`, `${name} review`, `${name} alternatives`), make("informational", `what is ${name}`, `how to use ${name}`));
}

/* ---------------- saved keywords ---------------- */

export interface Tracked { rows: Keyword[]; missing: boolean }
export async function loadKeywords(siteId?: string): Promise<Tracked> {
  try { return { rows: await list("keywords", siteId), missing: false }; }
  catch (e: any) { if (e?.code === 404) return { rows: [], missing: true }; throw e; }   // the table comes with appwrite/setup.py
}
/** Save keywords for a page. Ones the store already has are left as they are. Returns how many were new. */
export async function addKeywords(site: Site, ideas: Idea[], have: Keyword[]): Promise<Keyword[]> {
  const known = new Set(have.map(k => k.keyword)), out: Keyword[] = [];
  for (const i of ideas) {
    const keyword = cleanKeyword(i.keyword);
    if (!keyword || known.has(keyword)) continue;
    known.add(keyword);
    out.push(await create("keywords", { siteId: site.$id, keyword, path: i.path || null, intent: i.intent, volume: i.volume ?? null, difficulty: i.difficulty ?? null, cpc: i.cpc ?? null }));
  }
  return out;
}

/* ---------------- Google Search Console: which searches show which page (free) ---------------- */

export interface Ranking { query: string; path: string; clicks: number; impressions: number; position: number }
const cache = new Map<string, Promise<Ranking[]>>();
/** The last 90 days. Kept until the page is reloaded; Google updates it about once a day. */
export function loadRankings(site: Site): Promise<Ranking[]> {
  if (!site.gscProperty) return Promise.resolve([]);
  const id = site.$id + site.gscProperty;
  if (!cache.has(id)) {
    const req = ops("/google/gsc/keywords", { property: site.gscProperty, siteId: site.$id, domain: site.domain, days: 90 }).then(r => {
      // One page can have several URLs (with ?variant=, or inside a collection): add them up.
      const m = new Map<string, Ranking>();
      for (const x of r.rows as (Omit<Ranking, "path"> & { page: string })[]) {
        const path = pathOfUrl(x.page), k = `${x.query}|${path}`, e = m.get(k);
        if (!e) m.set(k, { query: x.query, path, clicks: x.clicks, impressions: x.impressions, position: x.position });
        else { const n = e.impressions + x.impressions; e.position = n ? (e.position * e.impressions + x.position * x.impressions) / n : e.position; e.clicks += x.clicks; e.impressions = n; }
      }
      return [...m.values()].sort((a, b) => b.impressions - a.impressions);
    });
    req.catch(() => cache.delete(id));
    cache.set(id, req);
  }
  return cache.get(id)!;
}

/* ---------------- paid look-ups (DataForSEO, through site-ops) ---------------- */

export const MARKETS = [
  { id: "us", label: "United States", location: 2840, language: "en" }, { id: "gb", label: "United Kingdom", location: 2826, language: "en" },
  { id: "ca", label: "Canada", location: 2124, language: "en" }, { id: "au", label: "Australia", location: 2036, language: "en" },
  { id: "de", label: "Germany", location: 2276, language: "de" }, { id: "fr", label: "France", location: 2250, language: "fr" },
];
const MARKET = "yancey-seo-market";
export const savedMarket = () => { try { return localStorage.getItem(MARKET) ?? "us"; } catch { return "us"; } };
export const saveMarket = (id: string) => { try { localStorage.setItem(MARKET, id); } catch { /* private window */ } };
export const marketArgs = (id: string) => { const m = MARKETS.find(x => x.id === id) ?? MARKETS[0]; return { location: m.location, language: m.language }; };
export const asIntent = (v: unknown, keyword: string, brand?: string): Intent => typeof v === "string" && v in INTENTS ? v as Intent : guessIntent(keyword, brand);

/** Look up who is on Google for these keywords and save the answer. Ten at a time; `onDone` runs after each batch. */
export async function checkRankings(site: Site, rows: Keyword[], market: string, onDone: (done: number) => void) {
  let cost = 0; const errors: string[] = [];
  for (let i = 0; i < rows.length; i += 10) {
    const batch = rows.slice(i, i + 10);
    const r = await ops("/seo/rankings", { keywords: batch.map(k => k.keyword), domain: site.domain, ...marketArgs(market) });
    cost += r.cost ?? 0;
    for (const x of r.keywords) {
      const row = batch.find(k => k.keyword === x.keyword);
      if (!row) continue;
      if (x.error) { errors.push(`${x.keyword}: ${x.error}`); continue; }
      await update("keywords", row.$id, { position: x.position ?? null, rankUrl: x.rankUrl ?? null, results: x.results, checkedAt: new Date().toISOString(),
        ...(x.volume != null && { volume: x.volume }), ...(x.difficulty != null && { difficulty: x.difficulty }), ...(x.cpc != null && { cpc: x.cpc }),
        ...(x.intent in INTENTS && { intent: x.intent }) });
    }
    onDone(Math.min(rows.length, i + 10));
  }
  return { cost, errors };
}

/** Which sites hold the most top-10 places across the store's keywords. */
export function shareOfResults(rows: Keyword[]) {
  const m = new Map<string, { domain: string; keywords: string[]; total: number }>();
  for (const k of rows) for (const d of new Set((k.results ?? []).map(r => r.domain))) {
    const e = m.get(d) ?? { domain: d, keywords: [], total: 0 };
    e.keywords.push(k.keyword); e.total += Math.min(...k.results!.filter(r => r.domain === d).map(r => r.position));
    m.set(d, e);
  }
  return [...m.values()].map(e => ({ domain: e.domain, keywords: e.keywords, position: e.total / e.keywords.length }))
    .sort((a, b) => b.keywords.length - a.keywords.length || a.position - b.position);
}
